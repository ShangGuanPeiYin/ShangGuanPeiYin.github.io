// Captured ArkMates footage, packed row-major at 30 fps without dropping frames.
// Every 480 x 500 cell shares the same registration point on the ground.
const scene = document.querySelector('.stage')
const controls = document.querySelector('.controls')
const toggle = controls.querySelector('.pause')
const route = scene.querySelector('.route')
const actor = scene.querySelector('.walker')
const pet = actor.querySelector('.pet')
const speech = actor.querySelector('.speech')
const marker = scene.querySelector('.marker')
const canvas = pet.querySelector('canvas')
const context = canvas.getContext('2d')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const frames = {move: 34, idle: 30, interact: 30}
const sheets = {}
let position = .5, direction = 1, time = 0, target = 1, manual = false
let margin, distance, speed, state = 'move', since = 0, restingUntil = 0
let paused = motion.matches, visible = true, frame, previous, lastCell

function place() {
  actor.style.transform = 'translateX(' + (margin+position*distance) + 'px)'
  if (manual) marker.style.left = (margin+target*distance) + 'px'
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
  context.drawImage(sheets[action],cell%6*480,Math.floor(cell/6)*500,480,500,0,0,480,500)
}
function face(next) {
  direction = next
  pet.style.transform = 'scaleX(' + direction + ')'
}
function arrive() {
  position = target
  restingUntil = time + (manual ? 2 : 1)
  change('idle',manual ? '到啦，博士！' : '巡逻完毕！')
  manual = false
  marker.hidden = true
  target = position<.5 ? 1 : 0
  place()
}
function tick(now) {
  const dt = previous ? Math.min(.08,(now-previous)/1000) : 0
  previous = now
  time += dt
  if (state==='interact' && time-since>=1) change('idle','博士，辛苦啦！')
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
function go(value) {
  target = Math.min(1,Math.max(0,value))
  manual = true
  restingUntil = 0
  face(target<position?-1:1)
  if (paused) {
    arrive()
    draw()
  } else {
    change('move','收到，出发！')
    marker.hidden = false
    place()
  }
}
route.onclick = event => go(event.detail ?
  (event.clientX-scene.getBoundingClientRect().left-margin)/distance : position>.5?0:1)
route.onkeydown = event => {
  if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
  event.preventDefault()
  go((manual?target:position)+(event.key==='ArrowLeft'?-.33:.33))
}
pet.onclick = () => {
  manual = false
  target = direction>0 ? 1 : 0
  marker.hidden = true
  restingUntil = time+1.5
  change('interact','博士，辛苦啦！')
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
