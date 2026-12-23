import { defineConfig } from '@cmodjs/rulebook'

export default defineConfig({
  plugins: { totalrecall: './.claude/rulebook' },
  tests: ['.claude/rulebook/tests/*.sh'],
})
