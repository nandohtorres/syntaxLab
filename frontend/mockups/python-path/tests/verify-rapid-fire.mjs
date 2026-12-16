// Runs every Rapid Fire rep through the real practice runner (runner.py), level by level,
// the same way the app does: each rep's answer is added to the growing program, then the
// rep's check runs, plus one check per data bubble so the shown values match real Python.
// Usage: node frontend/mockups/python-path/tests/verify-rapid-fire.mjs   (needs python on PATH)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { RAPID_FIRE_LEVELS, valueType } from '../content/rapidFire.js'

const runnerSource = readFileSync(fileURLToPath(new URL('../runner.py', import.meta.url)), 'utf8')

// Turns one data bubble into a Python assert that checks the real value behind it.
function bubbleCheck(name, value) {
  const type = valueType(value)
  if (type === 'function') return `assert callable(${name}) and ${name}.__name__ == "${name}"`
  if (type === 'class') return `assert isinstance(${name}, type) and ${name}.__name__ == "${name}"`
  if (type === 'object') {
    // Compare (class name, attributes) trees, so nested objects like Owner(pet=Dog(...)) check too.
    const classNames = [...new Set(value.match(/[A-Z]\w*(?=\()/g))]
    const builders = classNames.map(className => `"${className}": lambda **fields: ("${className}", fields)`).join(', ')
    return [
      'def _shape(value):',
      '    if isinstance(value, list): return [_shape(item) for item in value]',
      '    if hasattr(value, "__dict__") and not isinstance(value, type): return (type(value).__name__, {key: _shape(item) for key, item in vars(value).items()})',
      '    return value',
      `assert _shape(${name}) == eval(${JSON.stringify(value)}, {${builders}})`,
    ].join('\n')
  }
  return `assert ${name} == ${value} and type(${name}) is type(${value})`
}

const requests = RAPID_FIRE_LEVELS.flatMap(level => {
  let program = level.startingCode
  return level.steps.map((step, index) => {
    program = program ? `${program}\n${step.code}` : step.code
    const checks = [step.check, ...Object.entries(step.data).map(([name, value]) => bubbleCheck(name, value))]
    return {
      label: `level ${level.id}, rep ${index + 1} (${step.concept}): ${step.task}`,
      exercise: { id: `verify-${level.id}-${index}`, checks: checks.map(code => ({ label: code, code })) },
      files: { 'main.py': program },
    }
  })
})

const grader = `${runnerSource}
import json as _json, sys as _sys
_failures = []
for _request in _json.load(_sys.stdin):
    _result = _json.loads(grade_request({"exercise": _request["exercise"], "files": _request["files"]}))
    if not _result["passed"]:
        _failed = [c for c in _result["checks"] if not c["passed"]]
        _failures.append(f"{_request['label']}\\n  {_result['title']}: {_result['message']}\\n  {_failed}")
print("\\n".join(_failures) or "ok")
`

const report = execFileSync('python', ['-I', '-c', grader], { input: JSON.stringify(requests), encoding: 'utf8' }).trim()
if (report !== 'ok') {
  console.error(report)
  process.exit(1)
}
console.log(`Rapid Fire: all ${requests.length} reps pass across ${RAPID_FIRE_LEVELS.length} levels (including the full run).`)
