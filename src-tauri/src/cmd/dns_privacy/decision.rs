pub struct State {
    pub special: bool,
    pub enabled: bool,
    pub pending: bool,
    pub current: bool,
}

impl State {
    pub fn decide(&self, shared_changed: bool, choice: Option<bool>) -> Result<Option<bool>, &'static str> {
        if self.pending {
            return if self.current || shared_changed && self.enabled {
                Err("pending")
            } else {
                Ok(None)
            };
        }
        if !self.special {
            return Ok((!self.enabled).then_some(true));
        }
        match choice {
            Some(enabled) => Ok(Some(enabled)),
            None if self.enabled && shared_changed => Err("confirmation"),
            None => Ok(None),
        }
    }
}
pub fn check_token(token: &str, fresh: &str) -> Result<(), &'static str> {
    if token != fresh {
        return Err("stale");
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enabled_special_needs_a_choice_only_when_shared_template_changes() {
        let state = State {
            special: true,
            enabled: true,
            pending: false,
            current: false,
        };
        assert_eq!(state.decide(true, None), Err("confirmation"));
        assert_eq!(state.decide(false, None), Ok(None));
        assert_eq!(state.decide(true, Some(false)), Ok(Some(false)));
    }
    #[test]
    fn batch_requires_fresh_inputs_and_never_opts_in_unreadable_profiles() {
        let mut row = State {
            special: false,
            enabled: false,
            pending: true,
            current: false,
        };
        assert_eq!(row.decide(true, None), Ok(None));
        row.enabled = true;
        assert_eq!(row.decide(true, None), Err("pending"));
        row.pending = false;
        row.enabled = false;
        assert_eq!(row.decide(true, None), Ok(Some(true)));
        row.special = true;
        assert_eq!(row.decide(true, None), Ok(None));
        assert_eq!(row.decide(true, Some(true)), Ok(Some(true)));
        assert_eq!(check_token("preview", "changed"), Err("stale"));
    }
}
