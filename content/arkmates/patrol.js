// The scene is decorative. All product information and downloads work without JS.
const scene = document.querySelector('.stage')
const controls = document.querySelector('.controls')
const toggle = controls.querySelector('.pause')
const route = scene.querySelector('.route')
const actor = scene.querySelector('.walker')
const pet = actor.querySelector('.pet')
const speech = actor.querySelector('.speech')
const marker = scene.querySelector('.marker')
const shadow = scene.querySelector('.shadow')
const motion = matchMedia('(prefers-reduced-motion: reduce)')
const part = id => pet.querySelector('#' + id)
const transform = (node, value) => node.setAttribute('transform', value)
const rotate = (id, degrees, x, y) => transform(part(id), 'rotate(' + [degrees,x,y].join(' ') + ')')
const clamp = (v,min,max) => Math.min(max,Math.max(min,v))
const legs = ['near','far'].map(name => {
  const thigh = part(name + '-leg')
  return { thigh, shin: thigh.querySelector('.shin'), boot: thigh.querySelector('.boot') }
})

// One stride is 88 SVG units. During stance the boot moves backwards at
// ground speed. On the return stroke the knee bends to clear the desk.
const stride = 88
function leg({thigh,shin,boot}, phase, hip, bob, amount) {
  const swing = Math.max(0, -Math.sin(phase * Math.PI * 2))
  const dx = amount * stride * (phase < .5 ? .25-phase : phase-.75)
  const dy = 47 - bob - 13*swing*amount
  const half = Math.acos(Math.min(1,Math.hypot(dx,dy)/52)) * 180/Math.PI
  const angle = -Math.atan2(dx,dy)*180/Math.PI
  transform(thigh, 'translate(' + hip + ' ' + (227+bob) + ') rotate(' + (angle-half) + ')')
  transform(shin, 'translate(0 26) rotate(' + (2*half) + ')')
  transform(boot, 'translate(0 26) rotate(' + (12*swing*amount-angle-half) + ')')
}

let position = .55, direction = 1, phase = .18, time = 0
let scale, length, margin, destination = null
let patrolEnd = 1, pauseUntil = 0, helloUntil = 0, turnAt = -1, walk = 1
let paused = motion.matches, visible = true, frame, previous
scene.hidden = controls.hidden = false

function place() {
  actor.style.transform = 'translateX(' + (margin+position*length) + 'px)'
  if (destination !== null) marker.style.left = (margin+destination*length) + 'px'
}
function measure() {
  scale = pet.offsetHeight / 300
  margin = Math.min(scene.clientWidth*.38, Math.max(80,130*scale))
  length = Math.max(1,scene.clientWidth-2*margin)
  place()
}
new ResizeObserver(measure).observe(scene)
measure()

function pose() {
  const happy = time < helloUntil
  const cycle = phase * Math.PI * 2
  const bob = (2*Math.cos(cycle*2)+1)*walk + Math.sin(time*3)*(1-walk)
  const sway = Math.sin(cycle)*walk
  const blink = happy ? .09 : clamp(Math.abs((time+1)%3.8-1.95)*14,.07,1)
  const turn = 1 - .24 * Math.max(0,1-(time-turnAt)/.2)
  pet.style.transform = 'scaleX(' + direction*turn + ')'
  shadow.style.transform = 'translateX(-50%) scaleX(' + (.96+bob*.024) + ')'
  legs.forEach((rig,i) => leg(rig,(phase+i/2)%1,i ? 145 : 121,bob,walk))
  transform(part('torso'), 'translate(' + sway*1.6 + ' ' + bob + ')')
  rotate('tail', Math.sin(time*4)*8+sway*4,113,214)
  rotate('scarf', 6*walk+Math.sin(time*6)*5,107,167)
  rotate('head', happy ? 9 : 2*sway+Math.sin(time*2),136,161)
  rotate('ears', Math.sin(time*5)*1.7+(happy?5:0),130,76)
  rotate('lock', sway*6+Math.sin(time*3)*3,68,102)
  transform(part('eyes'), 'translate(0 122) scale(1 ' + blink + ') translate(0 -122)')
  part('smile').setAttribute('d',happy?'M135 144H150Q143 161 135 144Z':'M137 145Q142 150 147 145')
  const arm = 27*Math.cos(cycle)*walk
  transform(part('far-arm'),'translate(158 174) rotate('+ (happy?-115+14*Math.sin(time*17):-arm-8) +')')
  transform(part('near-arm'),'translate(102 174) rotate('+ (arm+10) +')')
}

function speak(text) {
  if (speech.textContent !== text) speech.textContent = text
}
function tick(now) {
  const dt = previous ? Math.min(.05,(now-previous)/1000) : 0
  previous = now
  time += dt
  const moving = time >= pauseUntil
  walk = clamp(walk + (moving?1:-1)*dt*6,0,1)
  if (moving) {
    const target = destination ?? patrolEnd
    const distance = stride*scale*dt*1.07
    phase = (phase+distance/(stride*scale))%1
    if (Math.abs(target-position)*length <= distance) {
      position = target
      const manual = destination !== null
      patrolEnd = target < .5 ? 1 : 0
      destination = null
      marker.hidden = true
      pauseUntil = time + (manual ? 2.1 : 1.1)
      speak(manual ? '到达指定地点！' : '一切正常！')
    } else {
      const next = Math.sign(target-position)
      if (direction !== next) turnAt = time
      direction = next
      position += direction*distance/length
      if (destination === null && time>2) speak('巡逻中…')
    }
    place()
  }
  pose()
  frame = requestAnimationFrame(tick)
}
function sync() {
  cancelAnimationFrame(frame)
  previous = 0
  toggle.setAttribute('aria-label',paused?'继续巡逻':'暂停巡逻')
  toggle.title = toggle.getAttribute('aria-label')
  toggle.classList.toggle('stopped',paused)
  if (!paused && visible && !document.hidden) frame = requestAnimationFrame(tick)
}
toggle.onclick = () => { paused = !paused; sync() }
motion.onchange = () => { paused = motion.matches; sync() }
document.addEventListener('visibilitychange',sync)
new IntersectionObserver(([entry]) => { visible=entry.isIntersecting; sync() }).observe(scene)

function go(target) {
  destination = clamp(target,0,1)
  helloUntil = pauseUntil = 0
  if (paused) {
    direction = destination<position ? -1 : 1
    position = destination
    destination = null
    walk = 0
    pose()
    speak('到达指定地点！')
  } else {
    speak('收到，出发！')
  }
  marker.hidden = destination === null
  place()
}
route.onclick = event => go(event.detail ?
  (event.clientX-scene.getBoundingClientRect().left-margin)/length : position>.5?0:1)
route.onkeydown = event => {
  if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
  event.preventDefault()
  go((destination??position)+(event.key==='ArrowLeft'?-.33:.33))
}
pet.onclick = () => {
  destination = null
  marker.hidden = true
  helloUntil = time+1.45
  pauseUntil = time+1.65
  speak(speech.textContent==='博士，辛苦啦！'?'要休息一下吗？':'博士，辛苦啦！')
  pose()
}
if (paused) walk=0
pose()
sync()
