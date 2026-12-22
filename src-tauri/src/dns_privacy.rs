//! Pure analysis of local DNS and TUN mappings. No system or network inspection.
use serde::{Deserialize, Serialize};
use serde_yaml_ng::{Mapping, Value};
use std::net::{IpAddr, SocketAddr};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Preset {
    Alibaba,
    Tencent,
    Google,
    Cloudflare,
}

impl Preset {
    pub fn url(self) -> &'static str {
        match self {
            Self::Alibaba => "https://dns.alidns.com/dns-query",
            Self::Tencent => "https://doh.pub/dns-query",
            Self::Google => "https://dns.google/dns-query",
            Self::Cloudflare => "https://cloudflare-dns.com/dns-query",
        }
    }
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    pub presets: Vec<Preset>,
    pub strengthen_tun: bool,
    pub restore_certificate: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Plan {
    pub shared: Mapping,
    pub tun: Mapping,
    pub fields: Vec<Field>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Field {
    pub path: String,
    pub before: Value,
    pub after: Value,
    pub status: &'static str,
    pub reasons: Vec<&'static str>,
}

impl Field {
    fn new(path: impl Into<String>, value: Option<&Value>) -> Self {
        let before = value.cloned().unwrap_or_default();
        Self {
            path: path.into(),
            after: before.clone(),
            before,
            status: "safe",
            reasons: vec![],
        }
    }

    fn flag(&mut self, status: &'static str, reason: &'static str) {
        if self.status == "safe" || status == "risk" || self.status == "notice" {
            self.status = status;
        }
        if !self.reasons.contains(&reason) {
            self.reasons.push(reason);
        }
    }

    fn apply(self, map: &mut Mapping, fields: &mut Vec<Self>) {
        if self.after != self.before {
            let (_, key) = self.path.split_once('.').unwrap();
            map.insert(key.into(), self.after.clone());
        }
        fields.push(self);
    }
}

fn entries(value: &Value) -> &[Value] {
    match value {
        Value::Null => &[],
        Value::Sequence(items) => items,
        other => std::slice::from_ref(other),
    }
}

fn inspect(value: &Value, field: &mut Field, bootstrap: bool) -> bool {
    let Some(raw) = value.as_str() else {
        field.flag("unknown", "unknown");
        return false;
    };
    let addr = raw.split('#').next().unwrap_or_default();
    let scheme = addr.split_once("://").map(|(s, _)| s);
    if matches!(scheme, Some("tcp" | "udp")) || addr.parse::<IpAddr>().is_ok() || addr.parse::<SocketAddr>().is_ok() {
        field.flag("risk", "plaintext");
        return false;
    }
    if matches!(scheme, Some("https" | "tls" | "quic"))
        && let Ok(url) = reqwest::Url::parse(addr)
        && let Some(host) = url.host_str()
        && !addr.contains(char::is_whitespace)
    {
        if bootstrap && host.trim_matches(['[', ']']).parse::<IpAddr>().is_err() {
            field.flag("unknown", "bootstrap");
            return false;
        }
        return true;
    }
    field.flag("unknown", "unknown");
    false
}

fn endpoint(item: &Value, field: &mut Field, restore: bool) -> Value {
    let Some((address, params)) = item.as_str().and_then(|s| s.split_once('#')) else {
        return item.clone();
    };
    let mut retained = vec![];
    for param in params.split('&') {
        let (key, value) = param.split_once('=').unwrap_or((param, ""));
        match key {
            "skip-cert-verify" if !matches!(value, "false" | "0") => {
                field.flag("risk", "certificate");
                if restore {
                    continue;
                }
            }
            "ecs" | "ecs-override" => field.flag("notice", "ecs"),
            _ if !param.contains('=') => field.flag("notice", "route"),
            _ => {}
        }
        retained.push(param);
    }
    if retained.is_empty() {
        return address.into();
    }
    format!("{address}#{}", retained.join("&")).into()
}

fn replacement(presets: &[Preset], values: &[Value]) -> Vec<Value> {
    let mut suffixes = vec![];
    for value in values {
        let suffix = value.as_str().and_then(|v| v.find('#').map(|i| &v[i..])).unwrap_or("");
        if !suffixes.contains(&suffix) {
            suffixes.push(suffix);
        }
    }
    if suffixes.is_empty() {
        suffixes.push("");
    }
    let mut items = vec![];
    for suffix in suffixes {
        for preset in presets {
            let item = Value::from(format!("{}{suffix}", preset.url()));
            if !items.contains(&item) {
                items.push(item);
            }
        }
    }
    items
}
fn upstream(dns: &Mapping, key: &str, options: &Options) -> Field {
    let mut field = Field::new(format!("dns.{key}"), dns.get(key));
    let value = field.before.clone();
    let mut kept = vec![];
    let mut adjusted = vec![];
    let mut preserve = false;
    let mut has_encrypted = false;
    for item in entries(&value) {
        let encrypted = inspect(item, &mut field, key == "default-nameserver");
        has_encrypted |= encrypted;
        let updated = endpoint(item, &mut field, encrypted && options.restore_certificate);
        if encrypted || updated.as_str().is_some_and(|s| s.contains('#')) {
            preserve |= !encrypted;
            kept.push(updated.clone());
        }
        adjusted.push(updated);
    }
    if field.reasons.contains(&"certificate") && !options.restore_certificate {
        return field;
    }
    if matches!(value, Value::Sequence(_)) {
        field.after = Value::Sequence(adjusted.clone());
    } else if let Some(first) = adjusted.first() {
        field.after = first.clone();
    }
    if preserve && key != "nameserver" {
        return field;
    }
    if entries(&value).is_empty() && matches!(key, "nameserver" | "default-nameserver") {
        field.flag("unknown", if key == "nameserver" { "unknown" } else { "bootstrap" });
    }
    match key {
        "nameserver" => {
            if !has_encrypted || !options.presets.is_empty() {
                let presets = if options.presets.is_empty() {
                    &[Preset::Alibaba, Preset::Tencent][..]
                } else {
                    &options.presets
                };
                kept = replacement(presets, &adjusted);
            }
        }
        "default-nameserver" if kept.is_empty() => {
            field.flag("unknown", "bootstrap");
            return field;
        }
        "default-nameserver" | "fallback" if !entries(&value).is_empty() => {}
        _ => return field,
    }
    field.after = Value::Sequence(kept);
    if key == "fallback" && entries(&field.after).is_empty() {
        field.flag("notice", "filter");
    }
    field
}

fn audit_dns(dns: &mut Mapping, options: &Options, fields: &mut Vec<Field>) {
    let mut enabled = Field::new("dns.enable", dns.get("enable"));
    if enabled.before != true {
        enabled.flag("risk", "disabled");
        enabled.after = true.into();
    }
    enabled.apply(dns, fields);
    if let Some(listen) = dns.get("listen").and_then(Value::as_str)
        && !listen.is_empty()
        && !listen.parse::<SocketAddr>().is_ok_and(|addr| addr.ip().is_loopback())
    {
        let mut field = Field::new("dns.listen", dns.get("listen"));
        field.flag("notice", "listen");
        fields.push(field);
    }
    let ordinary = upstream(dns, "nameserver", options);
    let mut policy = "safe";
    let mut inherited = ordinary.status;
    let routed = ordinary.reasons.contains(&"route");
    for key in ["nameserver-policy", "proxy-server-nameserver-policy"] {
        if let Some(map) = dns.get(key).and_then(Value::as_mapping) {
            for (rule, value) in map {
                let mut field = Field::new(format!("dns.{key}.{}", rule.as_str().unwrap_or("?")), Some(value));
                if key == "proxy-server-nameserver-policy"
                    && entries(dns.get("proxy-server-nameserver").unwrap_or(&Value::Null)).is_empty()
                {
                    field.status = "na";
                } else {
                    for item in entries(value) {
                        inspect(item, &mut field, false);
                        endpoint(item, &mut field, false);
                    }
                    if entries(value).is_empty() {
                        field.flag("unknown", "unknown");
                    }
                    field.flag("notice", "policy");
                    if key == "nameserver-policy" && matches!(field.status, "risk" | "unknown") && policy != "risk" {
                        policy = field.status;
                        if inherited != "risk" {
                            inherited = policy;
                        }
                    }
                }
                fields.push(field);
            }
        }
    }
    ordinary.apply(dns, fields);
    for key in [
        "default-nameserver",
        "fallback",
        "proxy-server-nameserver",
        "direct-nameserver",
    ] {
        let mut field = upstream(dns, key, options);
        if key == "fallback" && matches!(field.status, "risk" | "unknown") && inherited != "risk" {
            inherited = field.status;
        }
        if matches!(key, "proxy-server-nameserver" | "direct-nameserver") && entries(&field.before).is_empty() {
            field.flag(inherited, "inherits");
            if key == "proxy-server-nameserver" && routed {
                field.flag("unknown", "proxyLoop");
            }
        }
        if key == "direct-nameserver"
            && !entries(&field.before).is_empty()
            && dns.get("direct-nameserver-follow-policy").and_then(Value::as_bool) == Some(true)
            && policy != "safe"
        {
            field.flag(policy, "policy");
        }
        field.apply(dns, fields);
    }
}

fn audit_tun(tun: &mut Mapping, options: &Options, fields: &mut Vec<Field>) {
    let mut enable = Field::new("tun.enable", tun.get("enable"));
    if enable.before != true {
        enable.status = "na";
        fields.push(enable);
        return;
    }
    fields.push(enable);
    let mut hijack = Field::new("tun.dns-hijack", tun.get("dns-hijack"));
    let entries_before = entries(&hijack.before);
    if !entries_before.iter().any(|v| v == "any:53" || v == "udp://any:53") {
        hijack.flag("unknown", "targeted");
    } else if !entries_before.iter().any(|v| v == "tcp://any:53") {
        hijack.flag("risk", "tcp");
        if let Value::Sequence(values) = &mut hijack.after {
            values.push("tcp://any:53".into());
        }
    }
    hijack.apply(tun, fields);

    let mut route = Field::new("tun.auto-route", tun.get("auto-route"));
    let auto = route.before == true;
    if !auto {
        route.flag("unknown", "autoRoute");
    }
    fields.push(route);

    let mut excluded = Field::new("tun.route-exclude-address", tun.get("route-exclude-address"));
    if !entries(&excluded.before).is_empty() {
        excluded.flag("unknown", "exclusions");
    }
    fields.push(excluded);

    let mut mode = Field::new("tun.dns-mode", tun.get("dns-mode"));
    let name = mode.before.as_str().unwrap_or_default();
    let automatic = matches!(name, "" | "auto");
    if cfg!(target_os = "macos") && automatic {
        mode.flag("unknown", "native");
        if options.strengthen_tun && auto {
            mode.after = "native".into();
        }
    } else if !(automatic && auto || matches!(name, "hijack" | "native")) {
        mode.flag("unknown", "hijack");
    }
    mode.apply(tun, fields);
    let (key, reason) = match std::env::consts::OS {
        "windows" => ("strict-route", "strictRoute"),
        "linux" => ("auto-redirect", "autoRedirect"),
        _ => return,
    };
    let mut field = Field::new(format!("tun.{key}"), tun.get(key));
    if field.before != true {
        field.flag("notice", reason);
        if options.strengthen_tun && auto {
            field.after = true.into();
        }
    }
    field.apply(tun, fields);
}

pub fn optimize(shared: &Mapping, tun: &Mapping, options: &Options) -> Plan {
    let mut plan = Plan {
        shared: shared.clone(),
        tun: tun.clone(),
        fields: vec![],
    };
    let dns = plan
        .shared
        .entry("dns".into())
        .or_insert(Value::Mapping(Mapping::new()));
    if let Some(dns) = dns.as_mapping_mut() {
        audit_dns(dns, options, &mut plan.fields);
    } else {
        let mut field = Field::new("dns", Some(dns));
        field.flag("unknown", "unknown");
        plan.fields.push(field);
    }
    audit_tun(&mut plan.tun, options, &mut plan.fields);
    plan
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(text: &str) -> Mapping {
        serde_yaml_ng::from_str(text).unwrap()
    }

    #[test]
    fn smart_preserves_verified_upstreams_and_extensions() {
        let shared = parse(
            "dns: {enable: false, nameserver: [8.8.8.8, 'https://example.org/dns-query#Proxy'], respect-rules: true, extension: x}\nhosts: {local: 127.0.0.1}",
        );
        let plan = optimize(&shared, &Mapping::new(), &Options::default());
        assert_eq!(
            plan.shared,
            parse(
                "dns: {enable: true, nameserver: ['https://example.org/dns-query#Proxy'], respect-rules: true, extension: x}\nhosts: {local: 127.0.0.1}"
            )
        );
    }

    #[test]
    fn audit_separates_bootstrap_policy_and_inheritance() {
        let shared = parse(
            "dns: {nameserver: [8.8.8.8], default-nameserver: [system, 'tls://[2001:db8::1]'], direct-nameserver: [], fallback: [tcp://1.1.1.1], nameserver-policy: {corp: dhcp://eth0}}",
        );
        let plan = optimize(&shared, &Mapping::new(), &Options::default());
        let dns = &plan.shared["dns"];
        assert_eq!(dns["nameserver"][0], "https://dns.alidns.com/dns-query");
        assert_eq!(dns["default-nameserver"][0], "tls://[2001:db8::1]");
        assert_eq!(dns["fallback"], Value::Sequence(vec![]));
        assert_eq!(dns["nameserver-policy"], shared["dns"]["nameserver-policy"]);
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.nameserver-policy.corp" && f.status == "unknown")
        );
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.direct-nameserver" && f.status == "risk")
        );
    }

    #[test]
    fn retain_explicit_outbound_and_ecs_until_certificate_confirmation() {
        let shared = parse(
            "dns: {nameserver: ['https://example.com/dns-query#group&skip-cert-verify=true&ecs=192.0.2.0/24'], listen: ':53'}",
        );
        let plan = optimize(&shared, &Mapping::new(), &Options::default());
        let field = plan.fields.iter().find(|f| f.path == "dns.nameserver").unwrap();
        assert_eq!(field.status, "risk");
        assert_eq!(field.after, field.before);
        assert!(field.reasons.contains(&"ecs"));
        let options = Options {
            restore_certificate: true,
            presets: vec![Preset::Google, Preset::Cloudflare],
            ..Default::default()
        };
        let plan = optimize(&shared, &Mapping::new(), &options);
        assert_eq!(
            plan.shared["dns"]["nameserver"][0],
            "https://dns.google/dns-query#group&ecs=192.0.2.0/24"
        );
        assert_eq!(
            plan.shared["dns"]["nameserver"][1],
            "https://cloudflare-dns.com/dns-query#group&ecs=192.0.2.0/24"
        );
    }

    #[test]
    fn only_wildcard_tun_hijack_expands_and_is_idempotent() {
        for source in [
            "enable: false\ndns-hijack: ['any:53']",
            "enable: true\ndns-hijack: ['10.0.0.1:53']",
            "enable: true\ndns-hijack: []",
        ] {
            let tun = parse(source);
            assert_eq!(optimize(&Mapping::new(), &tun, &Options::default()).tun, tun);
        }
        let tun = parse("enable: true\nauto-route: true\ndns-hijack: ['any:53']");
        let plan = optimize(&Mapping::new(), &tun, &Options::default());
        assert_eq!(plan.tun["dns-hijack"][1], "tcp://any:53");
        let next = optimize(&plan.shared, &plan.tun, &Options::default());
        assert_eq!(next.tun, plan.tun);
        assert_eq!(next.shared, plan.shared);
    }

    #[test]
    fn template_preserves_unverified_bootstrap_and_reports_nested_policy() {
        let shared = parse(
            "dns: {enable: true, nameserver: [8.8.8.8, 'https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query'], default-nameserver: [system, 223.6.6.6, 8.8.8.8, '2400:3200::1', '2001:4860:4860::8888'], proxy-server-nameserver: ['https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query','tls://223.5.5.5'], direct-nameserver: [], nameserver-policy: {corp: ['quic://example.org', system]}, proxy-server-nameserver-policy: {office: ['tls://example.org', 10.0.0.1]}}",
        );
        let plan = optimize(&shared, &Mapping::new(), &Options::default());
        let mut expected = shared.clone();
        expected["dns"]["nameserver"].as_sequence_mut().unwrap().remove(0);
        assert_eq!(plan.shared, expected);
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.proxy-server-nameserver-policy.office" && f.status == "risk")
        );
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.default-nameserver" && f.reasons.contains(&"bootstrap"))
        );
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.nameserver-policy.corp" && f.status == "unknown")
        );
        let next = optimize(&plan.shared, &plan.tun, &Options::default());
        assert!(
            next.fields
                .iter()
                .any(|f| f.path == "dns.direct-nameserver" && f.status == "unknown")
        );
    }

    #[test]
    fn policy_applies_to_explicit_direct_resolver_only_when_following() {
        let shared = parse(
            "dns: {nameserver: ['8.8.8.8#Proxy'], nameserver-policy: {internal: 192.0.2.1}, direct-nameserver: ['quic://dns.example'], direct-nameserver-follow-policy: true}",
        );
        let plan = optimize(&shared, &Mapping::new(), &Options::default());
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.direct-nameserver" && f.status == "risk")
        );
        assert_eq!(
            plan.shared["dns"]["nameserver"][0],
            "https://dns.alidns.com/dns-query#Proxy"
        );
        let mut independent = shared;
        independent["dns"]["direct-nameserver-follow-policy"] = false.into();
        let plan = optimize(&independent, &Mapping::new(), &Options::default());
        assert!(
            plan.fields
                .iter()
                .any(|f| f.path == "dns.direct-nameserver" && f.status == "safe")
        );
    }
}
