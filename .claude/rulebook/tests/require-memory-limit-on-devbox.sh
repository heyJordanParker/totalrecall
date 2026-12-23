# rulebook-expect totalrecall/require-memory-limit-on-devbox
ssh devbox 'cd /tmp/tr-cache; export PATH=$PATH:~/.bun/bin; (time bun e2e10.ts data jarvis > o1) & wait'
# rulebook-expect totalrecall/require-memory-limit-on-devbox
ssh -o ConnectTimeout=15 root@devbox 'timeout 90 python3 /tmp/tr-cache/cost.py'
# rulebook-expect totalrecall/require-memory-limit-on-devbox
ssh devbox 'cd /tmp/tr-cache && bun test'

ssh devbox 'systemd-run --scope -q -p MemoryMax=1G -p MemorySwapMax=0 bun test'
ssh devbox 'which bun; ls ~/.bun/bin; free -m'
ssh devbox 'cmod update totalrecall@totalrecall'
bun test
