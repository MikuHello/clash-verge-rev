use super::{Content, Source, SubscriptionSnapshot, read_profiles};
use crate::{
    config::{IProfiles, PrfItem, PrfOption},
    utils::tmpl,
};
use anyhow::{Context as _, Result};
use smartstring::alias::String as Text;
use std::{fs, io::Write as _, path::Path};
use tempfile::NamedTempFile;

struct Staging<'a> {
    dir: &'a Path,
    files: Vec<NamedTempFile>,
    items: Vec<PrfItem>,
}

impl Staging<'_> {
    fn write(&mut self, prefix: &str, body: &str) -> Result<Text> {
        let mut file = tempfile::Builder::new()
            .prefix(prefix)
            .rand_bytes(16)
            .suffix(if prefix == "s" { ".js" } else { ".yaml" })
            .tempfile_in(self.dir)?;
        file.write_all(body.as_bytes())?;
        file.as_file().sync_all()?;
        let name = file
            .path()
            .file_name()
            .and_then(|s| s.to_str())
            .context("Invalid profile name")?
            .into();
        self.files.push(file);
        Ok(name)
    }

    fn extension(&mut self, kind: &str, body: Option<&str>, global: Option<&str>) -> Result<Option<Text>> {
        let Some(body) = body else { return Ok(None) };
        let file = self.write(&kind[..1], body)?;
        let uid: Text = global
            .unwrap_or_else(|| file.split('.').next().unwrap_or_default())
            .into();
        self.items.push(PrfItem {
            uid: Some(uid.clone()),
            itype: Some(kind.into()),
            file: Some(file),
            ..Default::default()
        });
        Ok(Some(uid))
    }

    fn profile(&mut self, uid: &str, content: &Content, existing: Option<&PrfItem>) -> Result<()> {
        let mut option = PrfOption {
            merge: self.extension("merge", content.merge.as_deref(), None)?,
            script: self.extension("script", content.script.as_deref(), None)?,
            rules: self.extension("rules", content.rules.as_deref(), None)?,
            proxies: self.extension("proxies", content.proxies.as_deref(), None)?,
            groups: self.extension("groups", content.groups.as_deref(), None)?,
            ..Default::default()
        };
        let mut item = PrfItem {
            uid: Some(uid.into()),
            name: content.name.as_deref().map(Into::into),
            desc: content.desc.as_deref().map(Into::into),
            selected: existing.and_then(|i| i.selected.clone()),
            ..Default::default()
        };
        match &content.source {
            Source::Local(text) => {
                item.itype = Some("local".into());
                item.file = Some(self.write("L", text)?);
            }
            Source::Remote {
                url,
                user_agent,
                with_proxy,
                self_proxy,
                timeout_seconds,
                danger_accept_invalid_certs,
            } => {
                item.itype = Some("remote".into());
                item.url = Some(url.as_str().into());
                item.file = existing
                    .and_then(|i| i.file.clone())
                    .or_else(|| Some(format!("R{}.yaml", nanoid::nanoid!(16)).into()));
                item.extra = existing.and_then(|i| i.extra);
                item.updated = existing.and_then(|i| i.updated);
                item.home = existing.and_then(|i| i.home.clone());
                option.allow_auto_update = Some(false);
                option.user_agent = user_agent.as_deref().map(Into::into);
                option.with_proxy = *with_proxy;
                option.self_proxy = *self_proxy;
                option.timeout_seconds = *timeout_seconds;
                option.danger_accept_invalid_certs = *danger_accept_invalid_certs;
            }
        }
        item.option = Some(option);
        self.items.push(item);
        Ok(())
    }
}

impl SubscriptionSnapshot {
    /// New files are unreferenced until profiles.yaml is atomically replaced. A failed
    /// write drops the temporary files and leaves the previous list and bodies intact.
    pub(crate) fn restore(&self, root: &Path) -> Result<IProfiles> {
        let old = read_profiles(root)?;
        let items = old.items.as_deref().context("Subscription list unavailable")?;
        if Self::capture(root)?.fingerprint()? == self.fingerprint()? {
            return Ok(old);
        }
        let dir = root.join("profiles");
        let mut stage = Staging {
            dir: &dir,
            items: Vec::new(),
            files: Vec::new(),
        };
        stage.extension(
            "merge",
            Some(self.merge.as_deref().unwrap_or(tmpl::ITEM_MERGE)),
            Some("Merge"),
        )?;
        stage.extension(
            "script",
            Some(self.script.as_deref().unwrap_or(tmpl::ITEM_SCRIPT)),
            Some("Script"),
        )?;
        let reserved: std::collections::HashSet<_> = self.subscriptions.iter().map(|s| s.uid.as_str()).collect();
        let mut restored = std::collections::HashSet::new();
        let mut first = None;
        for entry in &self.subscriptions {
            let kind = match entry.content.source {
                Source::Local(_) => "local",
                Source::Remote { .. } => "remote",
            };
            // Independent imports have different generated IDs. Reuse an unambiguous local
            // match without taking an ID reserved for another incoming subscription.
            let existing = items
                .iter()
                .find(|p| p.uid.as_deref() == Some(&entry.uid) && p.itype.as_deref() == Some(kind))
                .or_else(|| {
                    let mut matches = items.iter().filter(|p| {
                        p.itype.as_deref() == Some(kind)
                            && p.uid
                                .as_deref()
                                .is_some_and(|id| !reserved.contains(id) && !restored.contains(id))
                            && match &entry.content.source {
                                Source::Remote { url, .. } => p.url.as_deref() == Some(url),
                                Source::Local(_) => p.name.as_deref() == entry.content.name.as_deref(),
                            }
                    });
                    let candidate = matches.next()?;
                    matches.next().is_none().then_some(candidate)
                });
            let uid = existing.and_then(|i| i.uid.as_deref()).unwrap_or(&entry.uid);
            stage.profile(uid, &entry.content, existing)?;
            restored.insert(uid);
            first.get_or_insert_with(|| Text::from(uid));
        }
        let current = old.current.filter(|id| restored.contains(id.as_str())).or(first);
        let profiles = IProfiles {
            current,
            items: Some(stage.items),
        };
        let mut manifest = NamedTempFile::new_in(root)?;
        serde_yaml_ng::to_writer(&mut manifest, &profiles)?;
        manifest.as_file().sync_all()?;
        let mut created = scopeguard::guard(Vec::new(), |paths: Vec<std::path::PathBuf>| {
            for file in paths {
                let _ = fs::remove_file(file);
            }
        });
        for file in stage.files {
            let (_, path) = file.keep()?;
            created.push(path);
        }
        manifest.persist(root.join("profiles.yaml"))?;
        scopeguard::ScopeGuard::into_inner(created);
        Ok(profiles)
    }
}
