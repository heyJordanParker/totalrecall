import { defineRule } from '@cmodjs/rulebook'

const DEVBOX = /^(\w+@)?(devbox|dev-nbg-1)$/

const RUNS_A_SCRIPT = /(^|[;&|(\n]|\b(time|nohup|exec|env)\s|\btimeout\s+\S+\s)\s*(\w+=\S*\s+)*(\S*\/)?(bun|node|deno|python3?)\s/

export default defineRule({
  description: 'Give every test, replay, and script on devbox a memory limit.',
  message: 'devbox also runs the login every agent calls a model through. A script without a limit can end it.',
  fix: "Run it as `systemd-run --scope -q -p MemoryMax=1G -p MemorySwapMax=0 <command>`, one limit around all of its parts.",
  files: ['@command'],
  create(context) {
    return {
      Command(node) {
        if (node.program !== 'ssh') return
        const host = node.args.findIndex((arg) => DEVBOX.test(arg))
        if (host < 0) return
        const remote = [node.args.slice(host + 1).join(' '), node.input ?? ''].join('\n')
        if (RUNS_A_SCRIPT.test(remote)) context.report({ node })
      },
    }
  },
})
