# Request-time demotion of mid-conversation system messages for providers that collapse the
# request head (`compat.supportsMidConvoSystemMessages` and `compat.supportsToolSearch` both unset
# or false), which keeps the head stable for prompt caching. See
# patches/pi-system-demotion.patch and tests/pi-system-demotion/.
final: prev: {
  pi-coding-agent = prev.pi-coding-agent.overrideAttrs (old: {
    patches = (old.patches or [ ]) ++ [ ../patches/pi-system-demotion.patch ];
  });
}
