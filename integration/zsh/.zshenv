# Latty: zsh's shell integration, loaded without touching your
# own files. latty-engine starts zsh with ZDOTDIR pointing here (and the one
# you had in LATTY_ZSH_ZDOTDIR); this puts yours back, reads your .zshenv as
# zsh would have, then loads the integration in an interactive shell. zsh
# reads .zprofile, .zshrc and .zlogin from your ZDOTDIR afterwards, as ever.

if [[ -n ${LATTY_ZSH_ZDOTDIR+set} ]]; then
  ZDOTDIR=$LATTY_ZSH_ZDOTDIR
  builtin unset LATTY_ZSH_ZDOTDIR
else
  builtin unset ZDOTDIR
fi

{
  builtin typeset _latty_own=${ZDOTDIR-$HOME}/.zshenv
  [[ ! -r $_latty_own ]] || builtin source -- $_latty_own
} always {
  if [[ -o interactive && -n ${LATTY_SHELL_INTEGRATION-} ]]; then
    builtin source -- $LATTY_SHELL_INTEGRATION/zsh/latty-integration.zsh
  fi
  builtin unset _latty_own LATTY_SHELL_INTEGRATION
}
