// Captured ArkMates footage, packed row-major at 30 fps without dropping frames.
// Transparent rows below each planted sole in the 480 x 500 frames, measured
// at 50% opacity. Align the visible sole with the last row of the canvas.
const walkPadding = [10,11,12,12,11,11,11,11,11,12,11,11,11,11,12,11,10,9,7,6,7,9,7,7,7,7,8,8,9,9,10,10,10,10]
function solePadding(action, cell) {
  if (action === 'move') return walkPadding[cell]
  return action === 'interact' && cell >= 24 ? 15 : 14
}

const clock = document.querySelector('.tray time')
function updateClock() {
  const now = new Date()
  clock.textContent = now.toTimeString().slice(0,5) + '\n' + now.toLocaleDateString('zh-CN')
}
updateClock()
setInterval(updateClock, 10000)
const scene = document.querySelector('.stage')
const controls = document.querySelector('.controls')
const toggle = controls.querySelector('.pause')
const sound = controls.querySelector('.sound')
const tracks = controls.querySelectorAll('audio')
const greeting = '欸？博士？'
let muted = false
for (const track of tracks) track.volume = .65
sound.onclick = () => {
  muted = !muted
  for (const track of tracks) {
    track.pause()
    track.muted = muted
  }
  sound.classList.toggle('muted',muted)
  sound.title = muted ? '恢复声音' : '静音'
  sound.setAttribute('aria-label',sound.title)
}
const actor = scene.querySelector('.walker')
const pet = actor.querySelector('.pet')
const speech = actor.querySelector('.speech')
const canvas = pet.querySelector('canvas')
const context = canvas.getContext('2d')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const frames = {move: 34, idle: 30, interact: 30}
const sheets = {}
let position = .5, direction = 1, time = 0, target = 1
let margin, distance, speed, state = 'move', since = 0, restingUntil = 0
let paused = motion.matches, visible = true, frame, previous, lastCell

function place() {
  actor.style.transform = 'translateX(' + (margin+position*distance) + 'px)'
}
function measure() {
  speed = pet.offsetHeight*.36
  margin = Math.min(scene.clientWidth*.4, Math.max(80,pet.offsetHeight*.43))
  distance = Math.max(1,scene.clientWidth-2*margin)
  place()
}
function change(action, message) {
  state = action
  since = time
  speech.textContent = message
}
function draw() {
  const action = sheets[state] ? state : 'move'
  const cell = Math.floor((time-since)*30) % frames[action]
  if (lastCell === action+cell) return
  lastCell = action+cell
  context.clearRect(0,0,480,500)
  context.drawImage(sheets[action],cell%6*480,Math.floor(cell/6)*500,480,500,0,solePadding(action,cell),480,500)
}
function face(next) {
  direction = next
  pet.style.transform = 'scaleX(' + direction + ')'
}
function arrive() {
  position = target
  restingUntil = time + 1
  change('idle','巡逻完毕！')
  target = position<.5 ? 1 : 0
  place()
}
function tick(now) {
  const dt = previous ? Math.min(.08,(now-previous)/1000) : 0
  previous = now
  time += dt
  if (state==='interact' && time-since>=1) change('idle',greeting)
  if (time>=restingUntil) {
    if (state!=='move') change('move','巡逻中…')
    const step = speed*dt/distance
    if (Math.abs(target-position)<=step) {
      arrive()
    } else {
      if (direction!==Math.sign(target-position)) face(-direction)
      position += direction*step
      place()
    }
  }
  draw()
  frame = requestAnimationFrame(tick)
}
function sync() {
  cancelAnimationFrame(frame)
  previous = 0
  toggle.setAttribute('aria-label',paused?'继续巡逻':'暂停巡逻')
  toggle.title = toggle.getAttribute('aria-label')
  toggle.classList.toggle('stopped',paused)
  if (!scene.hidden && !paused && visible && !document.hidden) frame = requestAnimationFrame(tick)
}
// Ignore transparent parts of the canvas. Keyboard activation has no pointer coordinates.
function hitsPet(event) {
  if (!event.detail) return true
  const box = canvas.getBoundingClientRect()
  const ratio = (event.clientX-box.left)/box.width
  const x = Math.floor((direction>0 ? ratio : 1-ratio)*canvas.width)
  const y = Math.floor((event.clientY-box.top)/box.height*canvas.height)
  return context.getImageData(x,y,1,1).data[3] > 16
}
pet.onclick = event => {
  if (!hitsPet(event)) return
  if (!muted) {
    for (const track of tracks) {
      track.pause()
      track.currentTime = 0
      track.play().catch(() => { /* Either track can still play if the other fails. */ })
    }
  }
  restingUntil = time+1.5
  change('interact',greeting)
  if (paused) since -= .5
  draw()
}
toggle.onclick = () => { paused = !paused; sync() }

async function load(action) {
  const sheet = new Image()
  sheet.src = 'amiya-'+action+'.webp'
  await sheet.decode()
  sheets[action] = sheet
}
async function start() {
  await load('move')
  scene.hidden = controls.hidden = false
  measure()
  draw()
  new ResizeObserver(measure).observe(scene)
  new IntersectionObserver(([entry]) => { visible=entry.isIntersecting; sync() }).observe(scene)
  motion.onchange = () => { paused = motion.matches; sync() }
  document.addEventListener('visibilitychange',sync)
  sync()
  await Promise.all([load('idle'),load('interact')])
  if (paused && !time && state==='move') change('idle','你好，博士！')
  draw()
}
// Leave the download links usable even if an image cannot load.
start().catch(() => {
  cancelAnimationFrame(frame)
  scene.hidden = controls.hidden = true
})
