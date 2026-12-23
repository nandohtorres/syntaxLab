import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, IconButton, LinearProgress, ListItemIcon, ListItemText, Menu, MenuItem, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography, useMediaQuery } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import { insertNewlineAndIndent } from '@codemirror/commands'

import CodeSurface from './CodeSurface.jsx'
import CodeDrawer from './CodeDrawer.jsx'
import SymbolKeys from './SymbolKeys.jsx'
import { PHONE_LAYOUT_QUERY } from './layoutContext.js'
import { RAPID_FIRE_DRAWER_KEY, resetDrawer } from './codeDrawerStore.js'
import { mono } from './editorSupport.js'
import usePracticeRunner from './usePracticeRunner.js'
import RapidFireTimer from './RapidFireTimer.jsx'
import RapidFireTask from './RapidFireTask.jsx'
import RapidFireDataBank from './RapidFireDataBank.jsx'
import { FULL_RUN_ID, RAPID_FIRE_LEVELS, RAPID_FIRE_STORAGE_KEY, elapsedMs, formatDuration } from './content/rapidFire.js'

const EDITOR_LINE_HEIGHT = 27
// Typed text lines up with the "Type this" example: its 16px padding = the editor's 2px border + 14px inset,
// and 11px top padding plus CodeMirror's 4px content padding lands on the example's first line.
const EDITOR_BORDER = 2
const EXAMPLE_PADDING_X = 16
const EDITOR_PADDING_TOP = 11
const SAVED_RUN_LIMIT = 100
const FRESH_HIGHLIGHT_MS = 900
// The green window pulse shows before the next rep appears; long enough to see, short enough for a timed drill.
const PASS_PULSE_MS = 260
const PULSE_COLORS = { light: { correct: '#16a34a', error: '#dc2626' }, dark: { correct: '#4ade80', error: '#f87171' } }
const IDLE_CLOCK = { startedAt: null, finishedAt: null, pausedAt: null, pausedMs: 0 }
// Holding Ctrl+Space at least this long is a glance: the example blurs again on release. A quicker press toggles it.
const PEEK_HOLD_MS = 300
const COPY_LABEL_MS = 1600

const isPeekShortcut = event => event.key === ' ' && event.ctrlKey && !event.metaKey && !event.altKey
const peekLabel = count => `${count} ${count === 1 ? 'peek' : 'peeks'}`

function loadStore() {
  try { return JSON.parse(localStorage.getItem(RAPID_FIRE_STORAGE_KEY) || '{}') } catch { return {} }
}

function saveStore(changes) {
  try { localStorage.setItem(RAPID_FIRE_STORAGE_KEY, JSON.stringify({ ...loadStore(), ...changes })) } catch { /* the run still shows on screen */ }
}

// Runs saved before levels existed were all full runs.
const levelOfRun = saved => saved.level ?? FULL_RUN_ID

function bestOf(runs, levelId) {
  const times = runs.filter(saved => levelOfRun(saved) === levelId).map(saved => saved.ms)
  return times.length ? Math.min(...times) : null
}

function findLevel(levelId) {
  return RAPID_FIRE_LEVELS.find(level => level.id === levelId) ?? RAPID_FIRE_LEVELS[0]
}

// Newest first, so the bubble that just changed is always in view.
function startingBubbles(level) {
  return Object.entries(level.startingData).reverse()
}

function lineCount(text) {
  return text ? text.split('\n').length : 0
}

function resumedClock(clock, now = Date.now()) {
  return clock.pausedAt ? { ...clock, pausedAt: null, pausedMs: clock.pausedMs + now - clock.pausedAt } : clock
}

// The runner reports errors against the whole program; point them at the learner's own lines instead.
function readableFailure(message, step, linesBefore) {
  if (!message) return 'That run took too long. Check for an endless loop.'
  const withoutLabel = message.startsWith(`${step.task}: `) ? message.slice(step.task.length + 2) : message
  if (withoutLabel === 'The result did not match this check.') return 'Not quite. Match the example.'
  return withoutLabel
    .replace(/main\.py, /g, '')
    .replace(/\bline (\d+)/g, (_, line) => `line ${Math.max(1, Number(line) - linesBefore)}`)
}

export default function RapidFireMode({ onExit }) {
  const { status, run, restart } = usePracticeRunner()
  const [levelId, setLevelId] = useState(() => findLevel(loadStore().lastLevel).id)
  const level = findLevel(levelId)
  const [stepIndex, setStepIndex] = useState(0)
  const [acceptedCode, setAcceptedCode] = useState(level.startingCode)
  const [bubbles, setBubbles] = useState(() => startingBubbles(level))
  const [freshNames, setFreshNames] = useState([])
  const [clock, setClock] = useState(IDLE_CLOCK)
  const [misses, setMisses] = useState(0)
  const [feedback, setFeedback] = useState(null)
  // Each result restarts the window's border pulse; count alternates the animation name so repeats replay.
  const [pulse, setPulse] = useState({ kind: null, count: 0 })
  const [attempt, setAttempt] = useState(0)
  const [runs, setRuns] = useState(() => loadStore().runs ?? [])
  const [clockHidden, setClockHidden] = useState(() => Boolean(loadStore().hideClock))
  // The example is blurred on every rep. It shows only while shownRepKey matches the current rep,
  // so a new rep never flashes the previous answer before blurring it.
  const [alwaysShowExample, setAlwaysShowExample] = useState(() => Boolean(loadStore().alwaysShowExample))
  const [shownRepKey, setShownRepKey] = useState(null)
  const [peeks, setPeeks] = useState(0)
  const [settingsAnchor, setSettingsAnchor] = useState(null)
  const [copyResult, setCopyResult] = useState(null)
  const lastPeekedRepKey = useRef(null)
  const peekPressStartedAt = useRef(null)
  // Each submit gets a token; switching level bumps it so a run still in flight can't apply its result.
  const submitToken = useRef(0)
  const runInFlight = useRef(false)
  const refocusAfterRep = useRef(false)
  const clockRef = useRef(IDLE_CLOCK)
  const submitRef = useRef(null)
  const editorRef = useRef(null)
  const phone = useMediaQuery(PHONE_LAYOUT_QUERY)
  // Narrow phones get the compact header: smaller clock, Exit as an icon.
  const narrow = useMediaQuery(theme => theme.breakpoints.down('sm'))
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const advanceTimer = useRef(null)
  const flashTimer = useRef(null)
  const freshTimer = useRef(null)

  const steps = level.steps
  const step = steps[stepIndex]
  const finished = clock.finishedAt !== null
  const bestMs = bestOf(runs, levelId)
  const levelIndex = RAPID_FIRE_LEVELS.indexOf(level)
  const nextLevel = level.id !== FULL_RUN_ID ? RAPID_FIRE_LEVELS[levelIndex + 1] : null
  const repKey = `${attempt}-${stepIndex}`
  const exampleShown = alwaysShowExample || shownRepKey === repKey

  const startLevel = useCallback(nextLevelId => {
    const chosen = findLevel(nextLevelId)
    clearTimeout(flashTimer.current)
    clearTimeout(freshTimer.current)
    clearTimeout(advanceTimer.current)
    runInFlight.current = false
    submitToken.current += 1
    setLevelId(chosen.id)
    setStepIndex(0)
    setAcceptedCode(chosen.startingCode)
    setBubbles(startingBubbles(chosen))
    setFreshNames([])
    setClock(IDLE_CLOCK)
    setMisses(0)
    setPeeks(0)
    setFeedback(null)
    setPulse(current => ({ kind: null, count: current.count }))
    setAttempt(value => value + 1)
    saveStore({ lastLevel: chosen.id })
  }, [])

  const submit = useCallback(async value => {
    const typed = value.replace(/\s+$/, '')
    if (!typed || finished || runInFlight.current) return
    if (status === 'loading') { setFeedback({ kind: 'error', message: 'Python is still starting. One second.' }); return }
    if (status !== 'ready') return
    const token = ++submitToken.current
    runInFlight.current = true
    const program = acceptedCode ? `${acceptedCode}\n${typed}` : typed
    const outcome = await run({
      exercise: { id: `rapid-fire-${levelId}-${stepIndex}`, checks: [{ label: step.task, code: step.check }] },
      files: { 'main.py': program },
    })
    runInFlight.current = false
    if (token !== submitToken.current) return // the level changed while this rep was running
    clearTimeout(flashTimer.current)
    setPulse(current => ({ kind: outcome?.passed ? 'correct' : 'error', count: current.count + 1 }))
    if (outcome?.passed) {
      const changed = Object.keys(step.data)
      setAcceptedCode(program)
      setBubbles(current => [...Object.entries(step.data), ...current.filter(([name]) => !changed.includes(name))])
      setFreshNames(changed)
      clearTimeout(freshTimer.current)
      freshTimer.current = setTimeout(() => setFreshNames([]), FRESH_HIGHLIGHT_MS)
      refocusAfterRep.current = true
      setFeedback({ kind: 'correct' })
      flashTimer.current = setTimeout(() => setFeedback(null), PASS_PULSE_MS + 150)
      if (stepIndex === steps.length - 1) {
        const endedAt = Date.now()
        // Read the clock through the ref: a pause during this run must still count.
        const finalClock = { ...resumedClock(clockRef.current, endedAt), finishedAt: endedAt }
        const finishedRun = { level: levelId, ms: elapsedMs(finalClock), misses, peeks, finishedAt: new Date(endedAt).toISOString() }
        const updatedRuns = [...runs, finishedRun].slice(-SAVED_RUN_LIMIT)
        setClock(finalClock)
        setRuns(updatedRuns)
        saveStore({ runs: updatedRuns })
      } else {
        // Stay locked until the next rep shows, so a quick second Enter can't submit this rep again.
        runInFlight.current = true
        advanceTimer.current = setTimeout(() => {
          runInFlight.current = false
          if (token === submitToken.current) setStepIndex(index => index + 1)
        }, PASS_PULSE_MS)
      }
    } else {
      setMisses(count => count + 1)
      setFeedback({ kind: 'error', message: readableFailure(outcome?.message, step, lineCount(acceptedCode)) })
    }
  }, [acceptedCode, finished, levelId, misses, peeks, run, runs, status, step, stepIndex, steps.length])

  useEffect(() => { clockRef.current = clock }, [clock])
  // The editor remounts per rep; refocus it after a pass so a phone keyboard stays open between reps.
  useEffect(() => {
    if (!refocusAfterRep.current) return
    refocusAfterRep.current = false
    editorRef.current?.focus()
  }, [stepIndex])

  useEffect(() => { submitRef.current = submit }, [submit])
  useEffect(() => () => { clearTimeout(flashTimer.current); clearTimeout(freshTimer.current); clearTimeout(advanceTimer.current) }, [])

  // Focus mode: no page scroll behind the window, Esc exits.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Esc inside the settings menu only closes the menu.
    const onKeyDown = event => { if (event.key === 'Escape' && !event.target.closest?.('[role="menu"]')) onExit() }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [onExit])

  function togglePause() {
    setClock(current => current.pausedAt ? resumedClock(current) : { ...current, pausedAt: Date.now() })
  }

  function toggleClockHidden() {
    setClockHidden(hidden => {
      saveStore({ hideClock: !hidden })
      return !hidden
    })
  }

  function toggleAlwaysShowExample() {
    setAlwaysShowExample(always => {
      saveStore({ alwaysShowExample: !always })
      return !always
    })
  }

  // A peek counts once per rep, however many times the example is unblurred during it.
  const showExample = useCallback(() => {
    if (lastPeekedRepKey.current !== repKey) {
      lastPeekedRepKey.current = repKey
      setPeeks(count => count + 1)
    }
    setShownRepKey(repKey)
  }, [repKey])
  const hideExample = useCallback(() => setShownRepKey(null), [])
  const toggleExample = useCallback(() => (exampleShown ? hideExample() : showExample()), [exampleShown, hideExample, showExample])

  async function copyExample() {
    try {
      await navigator.clipboard.writeText(step.code)
      setCopyResult({ repKey, label: 'Copied' })
    } catch {
      setCopyResult({ repKey, label: "Couldn't copy" })
    }
  }
  useEffect(() => {
    if (!copyResult) return undefined
    const timer = setTimeout(() => setCopyResult(null), COPY_LABEL_MS)
    return () => clearTimeout(timer)
  }, [copyResult])
  const copyLabel = copyResult?.repKey === repKey ? copyResult.label : 'Copy'

  // Ctrl+Space: a quick press toggles the example, a held press shows it until the keys are released.
  // Listening on the window in the capture phase keeps the editor from also handling the keys.
  useEffect(() => {
    if (finished || alwaysShowExample) return undefined
    const onKeyDown = event => {
      if (!isPeekShortcut(event)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (exampleShown) {
        hideExample()
        peekPressStartedAt.current = null
      } else {
        showExample()
        peekPressStartedAt.current = Date.now()
      }
    }
    const onKeyUp = event => {
      if (peekPressStartedAt.current === null || (event.key !== ' ' && event.key !== 'Control')) return
      if (Date.now() - peekPressStartedAt.current >= PEEK_HOLD_MS) hideExample()
      peekPressStartedAt.current = null
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
    }
  }, [alwaysShowExample, exampleShown, finished, hideExample, showExample])

  // Multi-line reps: Enter keeps writing until the rep has as many lines as the example, then submits.
  const exampleLines = lineCount(step?.code ?? '')
  const keyBindings = useMemo(() => {
    const newLine = view => insertNewlineAndIndent(view)
    const submitTyped = view => { submitRef.current?.(view.state.doc.toString()); return true }
    return [
      { key: 'Enter', run: view => lineCount(view.state.doc.toString()) < exampleLines ? newLine(view) : submitTyped(view) },
      { key: 'Shift-Enter', run: newLine },
      { key: 'Mod-Enter', run: submitTyped },
    ]
  }, [exampleLines])

  // Typing starts the clock, and also picks it back up after a pause.
  const startClock = useCallback(() => setClock(current => current.startedAt ? resumedClock(current) : { ...current, startedAt: Date.now() }), [])

  // The editor, its status line and (on phones) symbol keys and a Submit button, so phones never depend on Enter.
  function renderTypingArea(inDrawer) {
    return <>
      {inDrawer && <SymbolKeys onInsert={text => editorRef.current?.insertText(text)} />}
      <Box sx={{
        border: `${EDITOR_BORDER}px solid`, borderColor: editorBorder, borderRadius: 2, overflow: 'hidden', transition: 'border-color 0.15s', flexShrink: 0,
        ...(inDrawer ? { flex: 1, minHeight: EDITOR_LINE_HEIGHT * 2 + 24, mx: 1 } : { height: Math.max(1, lineCount(step.code)) * EDITOR_LINE_HEIGHT + 24 }),
      }}>
        <CodeSurface key={`${attempt}-${stepIndex}`} ref={editorRef} onChange={startClock} keyBindings={keyBindings} autoFocus
          mode="dark" ariaLabel="Type the example here" lineNumbers={false} highlightActiveLine={false} lineHeight={EDITOR_LINE_HEIGHT} paddingTop={EDITOR_PADDING_TOP} textInset={EXAMPLE_PADDING_X - EDITOR_BORDER} />
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 2, minHeight: 24, ...(inDrawer && { px: 1.5, py: 1, flexWrap: 'wrap' }) }}>
        <Typography aria-live="polite" sx={{ fontSize: 14, color: 'error.main', fontFamily: mono }}>
          {feedback?.kind === 'error' ? feedback.message : ''}
        </Typography>
        {status === 'unavailable' && <Button size="small" onClick={restart}>Restart Python</Button>}
        <Typography sx={{ ml: 'auto', fontSize: 12, color: 'text.secondary', flexShrink: 0 }}>{status === 'loading' ? 'Starting Python...' : inDrawer ? 'Enter adds lines, then submits' : 'Enter to submit · Shift+Enter new line · Ctrl+Space peek'}</Typography>
        {inDrawer && <Button variant="contained" onClick={() => submitRef.current?.(editorRef.current?.getValue() ?? '')}>Submit</Button>}
      </Stack>
    </>
  }

  const panel = { border: '1px solid', borderColor: 'divider', borderRadius: 2, bgcolor: 'background.paper' }
  const sectionLabel = { fontSize: 10, letterSpacing: '0.13em', textTransform: 'uppercase', fontWeight: 700, color: 'text.secondary', mb: 0.75 }
  const editorBorder = feedback?.kind === 'correct' ? 'success.main' : feedback?.kind === 'error' ? 'error.main' : 'divider'
  const finishedMs = finished ? elapsedMs(clock) : null
  const levelRuns = runs.filter(saved => levelOfRun(saved) === levelId)
  const isNewBest = finished && levelRuns.length > 1 && finishedMs <= bestMs
  const paused = Boolean(clock.pausedAt)

  // A big window over the dimmed site; the backdrop does not close it, only Exit or Esc.
  return <Box role="dialog" aria-modal="true" aria-label="Rapid fire practice" sx={{
    position: 'fixed', inset: 0, zIndex: 1400, display: 'flex', alignItems: 'center', justifyContent: 'center',
    bgcolor: 'rgba(10, 12, 20, 0.6)', backdropFilter: 'blur(3px)',
    p: { xs: 1, md: 3 }, pt: { xs: 'max(8px, env(safe-area-inset-top, 0px))', md: 3 }, pb: { xs: 'max(8px, env(safe-area-inset-bottom, 0px))', md: 3 },
  }}>
    <Box data-rapid-fire-pulse={pulse.kind ?? 'none'} sx={theme => {
      const ring = PULSE_COLORS[theme.palette.mode][pulse.kind] ?? 'transparent'
      const parity = pulse.count % 2
      // Shake moves the window with "left", not a transform, so the phone drawer's fixed position is untouched.
      const shake = pulse.kind === 'error' && !reducedMotion
      return {
        position: 'relative', left: 0, width: '100%', maxWidth: 1100, height: { xs: '100%', md: '90vh' }, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        bgcolor: 'background.default', color: 'text.primary', borderRadius: 3, boxShadow: '0 30px 80px rgba(0, 0, 0, 0.4)',
        animation: shake ? `rapidWindowShake${parity} 0.35s ease` : 'none',
        [`@keyframes rapidWindowShake${parity}`]: { '0%, 100%': { left: 0 }, '25%': { left: '-8px' }, '50%': { left: '8px' }, '75%': { left: '-4px' } },
        // The ring sits above the content (and the phone drawer) without catching taps.
        '&::after': {
          content: '""', position: 'absolute', inset: 0, zIndex: 3, borderRadius: 'inherit', pointerEvents: 'none',
          animation: pulse.kind ? `rapidWindowRing${parity} ${pulse.kind === 'correct' ? 0.5 : 0.7}s ease-out forwards` : 'none',
        },
        [`@keyframes rapidWindowRing${parity}`]: {
          '0%': { boxShadow: `inset 0 0 0 3px ${ring}, inset 0 0 28px ${ring}66` },
          '60%': { boxShadow: `inset 0 0 0 3px ${ring}, inset 0 0 12px ${ring}33` },
          '100%': { boxShadow: `inset 0 0 0 3px ${ring}00, inset 0 0 0 ${ring}00` },
        },
      }
    }}>
      {/* Phones (xs): two tight rows, title and controls on top, levels below. Wider screens: one row. */}
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: { xs: 0.5, sm: 1, md: 2 }, rowGap: 1, px: { xs: 1.5, md: 3 }, py: { xs: 1, sm: 1.5 }, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ minWidth: 0, display: { xs: 'flex', sm: 'block' }, alignItems: 'baseline', gap: 0.75 }}>
          <Typography sx={{ fontSize: 10, letterSpacing: '0.13em', textTransform: 'uppercase', fontWeight: 700, color: 'primary.main', whiteSpace: 'nowrap' }}>Rapid fire</Typography>
          <Typography sx={{ fontSize: { xs: 13, sm: 14 }, color: 'text.secondary', whiteSpace: 'nowrap' }}>{finished ? 'Done' : `${stepIndex + 1} / ${steps.length}`}</Typography>
        </Box>
        {/* On phones the levels drop below the controls as one even row; numbers only, to stay one line tall. */}
        <ToggleButtonGroup exclusive size="small" value={levelId} onChange={(_, chosen) => chosen && startLevel(chosen)} aria-label="Choose a level" sx={{ order: { xs: 3, sm: 0 }, width: { xs: '100%', sm: 'auto' } }}>
          {RAPID_FIRE_LEVELS.map(choice => {
            const best = bestOf(runs, choice.id)
            const name = choice.id === FULL_RUN_ID ? 'Full run' : `Level ${choice.id}`
            return <ToggleButton key={choice.id} value={choice.id} aria-label={name} sx={{ flex: { xs: 1, sm: 'none' }, textTransform: 'none', lineHeight: 1.2, py: { xs: 0.5, sm: 0.5 }, px: { xs: 0.5, sm: 1.25 }, display: 'block', textAlign: { xs: 'center', sm: 'left' } }}>
              <Box sx={{ fontSize: 13, fontWeight: 650, whiteSpace: 'nowrap' }}>
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{name}</Box>
                <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>{choice.id === FULL_RUN_ID ? 'Full run' : choice.id}</Box>
              </Box>
              <Box sx={{ fontSize: 11, color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>{choice.id === FULL_RUN_ID ? `${choice.steps.length} reps` : choice.title}{best !== null && ` · ${formatDuration(best)}`}</Box>
            </ToggleButton>
          })}
        </ToggleButtonGroup>
        <Stack direction="row" sx={{ ml: 'auto', alignItems: 'center', gap: { xs: 0, sm: 0.5 } }}>
          {/* Hidden with visibility, not removed, so the header keeps its size when the clock is toggled. */}
          <Box aria-hidden={clockHidden} sx={{ textAlign: 'right', mr: 0.5, visibility: clockHidden ? 'hidden' : 'visible' }}>
            <RapidFireTimer clock={clock} compact={narrow} />
            <Typography sx={{ fontSize: 11, color: 'text.secondary', display: { xs: 'none', sm: 'block' } }}>{paused ? 'Paused' : `Best ${bestMs === null ? '--' : formatDuration(bestMs)}`}</Typography>
          </Box>
          <Tooltip title={paused ? 'Resume clock' : 'Pause clock'}>
            <span><IconButton aria-label={paused ? 'Resume clock' : 'Pause clock'} onClick={togglePause} disabled={!clock.startedAt || finished} size="small">{paused ? <PlayArrowIcon /> : <PauseIcon />}</IconButton></span>
          </Tooltip>
          <Tooltip title="Settings">
            <IconButton aria-label="Rapid fire settings" aria-haspopup="menu" aria-expanded={Boolean(settingsAnchor)} onClick={event => setSettingsAnchor(event.currentTarget)} size="small"><SettingsOutlinedIcon /></IconButton>
          </Tooltip>
          {narrow
            ? <Tooltip title="Exit"><IconButton aria-label="Exit rapid fire" onClick={onExit} size="small"><CloseIcon /></IconButton></Tooltip>
            : <Button onClick={onExit} variant="outlined" color="inherit" startIcon={<CloseIcon />} sx={{ flexShrink: 0, ml: 0.5 }}>Exit</Button>}
        </Stack>
      </Stack>
      {/* Above the Rapid Fire window (zIndex 1400) so the menu is never hidden behind it. */}
      <Menu anchorEl={settingsAnchor} open={Boolean(settingsAnchor)} onClose={() => setSettingsAnchor(null)} sx={{ zIndex: 1500 }}>
        <MenuItem onClick={toggleAlwaysShowExample}>
          <ListItemIcon>{alwaysShowExample && <CheckIcon fontSize="small" />}</ListItemIcon>
          <ListItemText>Always show example</ListItemText>
        </MenuItem>
        <MenuItem onClick={toggleClockHidden}>
          <ListItemIcon>{clockHidden && <CheckIcon fontSize="small" />}</ListItemIcon>
          <ListItemText>Hide clock</ListItemText>
        </MenuItem>
        {/* The drawer's reset lives here, outside the drawer, like the practice pages' header control. */}
        {phone && !finished && <MenuItem onClick={() => { resetDrawer(RAPID_FIRE_DRAWER_KEY); setSettingsAnchor(null) }}>
          <ListItemIcon />
          <ListItemText>Reset code panel</ListItemText>
        </MenuItem>}
      </Menu>
      <LinearProgress aria-label="Rapid fire progress" variant="determinate" value={(finished ? steps.length : stepIndex) / steps.length * 100} sx={{ height: 4, flexShrink: 0 }} />

      <Box sx={{ flex: 1, overflowY: 'auto', px: { xs: 2, md: 4 }, py: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {finished ? <Box sx={{ ...panel, p: { xs: 2.5, md: 4 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{level.id === FULL_RUN_ID ? 'Full run' : `Level ${level.id} · ${level.title}`} · {isNewBest ? 'New best time' : 'Your time'}</Typography>
            <Typography sx={{ fontFamily: mono, fontSize: 44, fontWeight: 750, color: isNewBest ? 'primary.main' : 'text.primary' }}>{formatDuration(finishedMs)}</Typography>
            <Typography sx={{ color: 'text.secondary' }}>{misses} wrong {misses === 1 ? 'try' : 'tries'} · {peekLabel(peeks)} · best {formatDuration(bestMs)}</Typography>
          </Box>
          <Box>
            <Typography sx={sectionLabel}>Last runs on this level</Typography>
            {levelRuns.slice(-10).reverse().map(saved => <Stack key={saved.finishedAt} direction="row" sx={{ gap: 2, py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography sx={{ fontFamily: mono, fontSize: 13, minWidth: 70 }}>{formatDuration(saved.ms)}</Typography>
              <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{saved.misses} wrong{saved.peeks !== undefined && ` · ${peekLabel(saved.peeks)}`}</Typography>
              <Typography sx={{ fontSize: 13, color: 'text.secondary', ml: 'auto' }}>{new Date(saved.finishedAt).toLocaleDateString()}</Typography>
            </Stack>)}
          </Box>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button variant="contained" onClick={() => startLevel(levelId)} autoFocus>Redo {level.id === FULL_RUN_ID ? 'full run' : 'level'}</Button>
            {nextLevel && <Button variant="outlined" onClick={() => startLevel(nextLevel.id)}>{nextLevel.id === FULL_RUN_ID ? 'Try the full run' : `Next: Level ${nextLevel.id}`}</Button>}
            <Button variant="text" onClick={onExit}>Exit</Button>
          </Stack>
        </Box> : <>
          <Box>
            <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 0.5 }}>{step.concept} · rep {step.rep} of {step.repCount}</Typography>
            <Typography component="h2" sx={{ fontSize: { xs: 22, md: 28 }, fontWeight: 700, letterSpacing: '-0.5px', textWrap: 'balance' }}><RapidFireTask text={step.task} /></Typography>
            {step.tip && <Box sx={{ mt: 1 }}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                <LightbulbOutlinedIcon aria-hidden="true" sx={{ fontSize: 18, color: 'warning.main' }} />
                <Typography sx={{ fontSize: 14, fontWeight: 700 }}>Python tip</Typography>
              </Stack>
              <Box component="ul" sx={{ m: 0, mt: 0.25, pl: 4.5, color: 'text.secondary' }}>
                <Typography component="li" sx={{ fontSize: 14 }}>{step.tip}</Typography>
              </Box>
            </Box>}
          </Box>
          <Box>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 0.5, minHeight: { xs: 40, md: 32 } }}>
              <Typography sx={{ ...sectionLabel, mb: 0 }}>Type this</Typography>
              {!alwaysShowExample && <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                {exampleShown ? `${phone ? 'Tap' : 'Click'} to blur` : phone ? 'Tap to unblur' : 'Click or Ctrl+Space to unblur'}
              </Typography>}
              {/* Only while the code is readable. Keeps focus in the editor, so it can be pasted right away. */}
              {exampleShown && <Button size="small" color="inherit" onMouseDown={event => event.preventDefault()} onClick={copyExample} aria-live="polite"
                startIcon={copyLabel === 'Copied' ? <CheckIcon /> : <ContentCopyIcon />}
                sx={{ ml: 'auto', minHeight: { xs: 40, md: 32 }, flexShrink: 0, textTransform: 'none', color: copyLabel === 'Copied' ? 'success.main' : 'text.secondary' }}>{copyLabel}</Button>}
            </Stack>
            {/* Blurred until the learner peeks. Pressing it keeps focus in the editor, so a phone keyboard stays open. */}
            <Box component="pre" role={alwaysShowExample ? undefined : 'button'} tabIndex={alwaysShowExample ? undefined : 0}
              aria-label={exampleShown ? `Example to type: ${step.code}` : 'Example to type, blurred. Press to show it.'}
              onMouseDown={event => event.preventDefault()}
              onClick={alwaysShowExample ? undefined : toggleExample}
              onKeyDown={event => { if (!alwaysShowExample && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); toggleExample() } }}
              sx={{
                ...panel, m: 0, px: `${EXAMPLE_PADDING_X}px`, py: 1.5, fontFamily: mono, fontSize: 16, lineHeight: `${EDITOR_LINE_HEIGHT}px`, color: 'text.secondary', overflowX: 'auto', whiteSpace: 'pre',
                cursor: alwaysShowExample ? 'text' : 'pointer', userSelect: exampleShown ? 'text' : 'none',
              }}>
              {/* Only the text blurs, so the box keeps its crisp border. */}
              <Box component="span" sx={{ display: 'inline-block', filter: exampleShown ? 'none' : 'blur(7px)', transition: 'filter 0.15s' }}>{step.code}</Box>
            </Box>
          </Box>
          {!phone && renderTypingArea(false)}
        </>}
        <Box>
          <Typography sx={sectionLabel}>Your data</Typography>
          <RapidFireDataBank bubbles={bubbles} freshNames={freshNames} />
        </Box>
      </Box>
      {phone && !finished && <CodeDrawer title="Type here" storageKey={RAPID_FIRE_DRAWER_KEY} defaultShare={0.45} zIndex={2}>{renderTypingArea(true)}</CodeDrawer>}
    </Box>
  </Box>
}
