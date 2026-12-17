import {vision,offset} from './vision.js?v=4';

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const tr = (zh, en) => document.documentElement.lang === 'en' ? en : zh;

const pressed = (el, value) => el.setAttribute('aria-pressed', String(value));
function select(key, value) {
  for (const b of all('[data-' + key + ']')) pressed(b, b.dataset[key] === String(value));
}
function remember(key, value, hash = location.hash) {
  if (value == null) params.delete(key);
  else params.set(key, value);
  history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + hash);
}
const scrub = $('#scrub'), clock = $('#clock');
function setProgress(time) {
  // At half speed, multiple refreshes can land on one 10 ms slider step.
  const ms = Math.round(time*100)*10;
  if (scrub.valueAsNumber !== ms) scrub.valueAsNumber = ms;
  const label = (ms/1000).toFixed(2) + ' / 4.00 s';
  if (clock.textContent === label) return;
  scrub.style.setProperty('--at', ms/40 + '%');
  clock.textContent = label;
}
function labelPlay(button, playing) {
  pressed(button, playing);
  button.ariaLabel = playing ? tr('暂停', 'Pause') : tr('播放', 'Play');
}
function cycleSpeed(button, onChange) {
  const rates = [.5, 1, .25];
  let i = 0;
  button.onclick = () => {
    i = (i + 1) % rates.length;
    button.textContent = rates[i] + '×';
    onChange(rates[i]);
  };
}

function menu(open) {
  $('#menu').setAttribute('aria-expanded', String(open));
  $('#nav').classList.toggle('open', open);
}
$('#menu').onclick = () => menu(!$('#nav').classList.contains('open'));
document.addEventListener('click', e => { if (!e.target.closest('#menu')) menu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
const links = all('nav a');
function markSection() {
  const current = links.findLast(link => $(link.hash).getBoundingClientRect().top < innerHeight * .36);
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
addEventListener('scroll', markSection, {passive:true});
markSection();

const views = [
  ['showcase_studio_light', '回放单场比赛，把机器人看到的画面与场外视角对照。', 'Replay one match and compare a robot’s camera feed with the view from the stands.'],
  ['showcase_focus_dark', '将球场放大，观察抬脚、触球和支撑腿的变化。', 'Focus on the pitch to study a kick, the moment of contact and the supporting leg.'],
  ['showcase_tactical_svg', '切到俯视图，检查队友的相对位置和传球线路。', 'Switch to the tactical view to inspect team spacing and passing lanes.'],
  ['hero_parallel_light', '在多场回放之间切换，查看不同队伍在同一时刻的站位。', 'Switch between pitches to compare the teams’ positions at the same point in a replay.']
];
let view = 0, studioVisible = false;
const studioObserver = new IntersectionObserver(([entry])=>{
  if (!entry.isIntersecting) return;
  studioVisible = true;
  studioObserver.disconnect();
  showStudio();
}, {rootMargin:'360px'});
studioObserver.observe($('#studio'));
function showStudio() {
  const [file,zh,en] = views[view];
  const picture = $('#studioImage');
  const src = 'media/' + file + '.jpg';
  if (studioVisible && picture.getAttribute('src') !== src) picture.src = src;
  picture.alt = 'Studio · ' + $('[data-view="' + view + '"]').innerText.slice(2).trim();
  $('#studioCopy').textContent = tr(zh, en);
  select('view', view);
}
all('[data-view]').forEach(b => b.onclick = () => { view = Number(b.dataset.view); showStudio(); });
$('#fleetOpen').onclick = () => $('#fleet').showModal();
$('#zoom').onclick = () => {
  studioVisible = true;
  showStudio();
  const img = $('#lightbox img');
  img.src = $('#studioImage').src;
  img.alt = $('#studioImage').alt;
  $('#lightbox').showModal();
};
all('dialog').forEach(dialog => {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
});

// Keep old shared links useful after the three films moved to separate players.
const clips = all('#film article');
const replayIds = clips.map(clip => clip.id);
function resolveReplayLink() {
  const film = params.get('film');
  let hash = location.hash;
  if ((!hash || hash === '#film') && (replayIds.includes(film) || film === 'net')) hash = '#' + film;
  if (hash === '#net') hash = '#kits';
  if (hash === '#results') hash = '#touch';
  if (hash === '#experiment' || (!hash && params.has('offset'))) hash = '#team';
  for (const key of ['film','offset','compare']) params.delete(key);
  const query = params.size ? '?' + params : '';
  if (hash !== location.hash || query !== location.search) {
    history.replaceState(null, '', location.pathname + query + hash);
  }
  return document.getElementById(hash.slice(1));
}

// Start each replay independently. Two players can share a phone screen.
const cameraDialog = $('#cameraDialog');
const closeup = cameraDialog.querySelector('video');
const players = clips.map(clip => clip.querySelector('video'));
// Defer below-the-fold artwork so the overview has the first network slots.
const posters = new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    target.poster = target.dataset.poster;
    posters.unobserve(target);
  }
}, {rootMargin:'160px'});
players.forEach(video=>posters.observe(video));
const inView = new Set();
const playbackThreshold = .2;
function syncReplay(video) {
  if (document.pictureInPictureElement === video) return;
  if (document.hidden || cameraDialog.open || !inView.has(video)) {
    video.pause();
    return;
  }
  video.muted = true;
  video.play().catch(error => {
    // Scrolling away can cancel play(). Native controls remain available
    // if the device blocks autoplay.
    if (error.name !== 'AbortError' && error.name !== 'NotAllowedError') {
      console.warn('Replay unavailable', video.currentSrc, error);
    }
  });
}

// Exclude the sticky navigation from the visible part of the page.
let watchVideo;
function observeReplays() {
  watchVideo?.disconnect();
  watchVideo = new IntersectionObserver(entries => {
    for (const {target: video, intersectionRatio, isIntersecting} of entries) {
      if (isIntersecting && video.preload === 'none') video.preload = 'metadata';
      const visible = intersectionRatio >= playbackThreshold;
      if (inView.has(video) === visible) continue;
      if (visible) inView.add(video);
      else inView.delete(video);
      syncReplay(video);
    }
  }, {rootMargin: '-' + $('header').offsetHeight + 'px 0px 0px', threshold: [0, playbackThreshold]});
  for (const video of players) watchVideo.observe(video);
}
new ResizeObserver(observeReplays).observe($('header'));
for (const video of players) {
  video.addEventListener('leavepictureinpicture', () => syncReplay(video));
}
document.addEventListener('visibilitychange', () => inView.forEach(syncReplay));

// The wide shot starts with one second of setup before the T2 rollout.
const kitFilm = $('#kitFilm');
const chapters = all('#kits .chapters button');
const notes = all('#kitsNote p');
const kitStage = $('#kitStage');
function showKitChapter() {
  const time = kitFilm.currentTime;
  const active = chapters.findLastIndex(button => time >= Number(button.dataset.start));
  const {scene, start} = chapters[active].dataset;
  let label = tr('布置动画','Setup animation');
  if (scene === 'shoe') label = tr('触球慢放','Slow motion');
  if (scene === 'shot' && time >= Number(start) + 1) label = tr('仿真回放','Simulation replay');
  if (kitStage.textContent !== label) kitStage.textContent = label;
  if (chapters[active].hasAttribute('aria-current')) return;
  chapters.forEach((button, i) => {
    if (i === active) button.setAttribute('aria-current','true');
    else button.removeAttribute('aria-current');
    notes[i].classList.toggle('active', i === active);
  });
}
for (const button of chapters) {
  button.onclick = () => {
    kitFilm.currentTime = Number(button.dataset.start);
    showKitChapter();
    syncReplay(kitFilm);
  };
}
kitFilm.addEventListener('timeupdate', showKitChapter);

// The viewer replays recorded poses. It does not run a simulator in the browser.
const world = $('#world'), stage = $('#stage'), panel = $('.hero-panel');
let viewer, visible = false, playing = !reduced.matches, rate = .5, time = reduced.matches ? 1.42 : 0;
let mode = 'single', field = 0, angleFrame = 0, last = 0;
const modes = {
  single:['双人传接球','Two-robot passing'],
  array:['多场回放','Multi-pitch replay'],
  chase:['跟随足球','Ball tracking'],
  top:['俯看接应路线','Passing lanes']
};
const cameras = vision(requestDraw);
if (Object.hasOwn(modes,params.get('view'))) mode = params.get('view');
const requested = Number(params.get('field'));
if (Number.isInteger(requested) && requested>=1 && requested<=32) field = requested - 1;

function suspendWorld() {
  cameras.pause();
  viewer?.suspend();
}
function describeWorld() {
  const grid = mode === 'array';
  world.dataset.view = mode;
  $('#viewTitle').textContent = tr(...modes[mode]);
  $('#sourceNote').textContent = grid ? tr('仿真回放','RECORDED PLAYS') : 'K1 × T2　/　3D REPLAY';
  $('#hint').textContent = grid ? tr('选择一块球场','Choose a pitch') : tr('拖动旋转球场','Drag to orbit');
  if (world.classList.contains('unavailable')) {
    $('#sourceNote').textContent = 'K1 × T2';
    $('#hint').textContent = tr('下方查看视频','Watch replays below');
  }
  stage.ariaLabel = grid ? tr('方向键选择球场，回车进入','Choose a pitch with arrow keys, Enter to open') : tr('拖动或用方向键旋转','Drag or use arrow keys to rotate');
  labelPlay($('#motion'),playing);
  select('mode',mode);
}
// Share the four-second timeline. HD is decoded only while inspecting a head.
const transport = $('.hero-panel .transport');
const feeds = all('#eyes .enlarge');
const headKeys = ['k1','t2'];
function playCloseup() {
  closeup.playbackRate = rate*2;
  if (!playing || document.hidden) {
    closeup.pause();
    return;
  }
  closeup.play().catch(error=>{
    if (error.name==='AbortError' || !cameraDialog.open) return;
    playing = false;
    labelPlay($('#motion'),false);
  });
}
function openCamera(index) {
  const feed = feeds[index];
  if (cameraDialog.open && closeup.src===feed.dataset.src) return;
  if (!cameraDialog.open) {
    suspendWorld();
    cameraDialog.querySelector('.head-player').append(transport);
    cameraDialog.showModal();
    inView.forEach(syncReplay);
  } else if (closeup.readyState) {
    time = closeup.currentTime/2;
  }
  select('camera',headKeys[index]);
  closeup.ariaLabel = headKeys[index].toUpperCase()+' '+tr('头部相机','Head camera');
  cameraDialog.querySelector('[role=status]').hidden = true;
  closeup.poster = feed.querySelector('canvas').toDataURL('image/jpeg',.9);
  closeup.defaultPlaybackRate = rate*2;
  closeup.src = feed.dataset.src;
  closeup.currentTime = Math.min(time*2,7.999);
  playCloseup();
}
feeds.forEach((feed,i)=>feed.onclick = ()=>openCamera(i));
all('[data-camera]').forEach((tab,i)=>tab.onclick = ()=>openCamera(i));
closeup.onclick = ()=>$('#motion').click();
closeup.onerror = ()=>{
  if (!cameraDialog.open) return;
  playing = false;
  labelPlay($('#motion'),false);
  cameraDialog.querySelector('[role=status]').hidden = false;
};
closeup.ontimeupdate = () => {
  if (!cameraDialog.open || closeup.seeking || !closeup.readyState) return;
  time = closeup.currentTime/2;
  setProgress(time);
};
cameraDialog.addEventListener('close',()=>{
  if (closeup.readyState || closeup.seeking) time = closeup.currentTime/2;
  closeup.pause();
  closeup.removeAttribute('src');
  closeup.removeAttribute('poster');
  closeup.load();
  panel.insertBefore(transport,$('.try'));
  inView.forEach(syncReplay);
  last = 0;
  requestDraw();
});
function render(now) {
  angleFrame = 0;
  if (!visible || document.hidden || cameraDialog.open || world.classList.contains('unavailable')) return;
  const dt = last ? Math.min((now - last) / 1000,.25) : 0;
  last = now;
  // Orbit gestures only change the spectator camera, never the replay clock.
  if (playing) time = (time + dt * rate) % 4;
  const show = mode === 'single' || mode === 'top';
  if (show) time = cameras.sync(offset(field),time,playing ? rate : 0);
  if (!viewer) cameras.draw(time,show);
  const moving = viewer?.render(time,now,playing);
  setProgress(time);
  if (moving || playing) requestDraw();
}
function requestDraw() {
  if (!angleFrame && visible && !document.hidden) angleFrame = requestAnimationFrame(render);
}
function changeMode(next, index = field) {
  if (next === 'array' || next === 'chase') cameras.pause();
  if (mode === 'array') time = viewer.localTime(index,time);
  if (next === 'array') time = viewer.arrayTime(index,time);
  field = index;
  mode = next;
  remember('view',mode === 'single' ? null : mode,'');
  remember('field',field ? field+1 : null);
  viewer.go(mode,index,reduced.matches);
  describeWorld();
  requestDraw();
}
function fallback() {
  playing = false;
  suspendWorld();
  viewer = null;
  panel.className = 'wide hero-panel fallback';
  $('#eyes').hidden = true;
  world.classList.remove('ready');
  world.classList.add('unavailable');
  mode = 'single';
  describeWorld();
  stage.removeAttribute('tabindex');
  stage.replaceChildren();
}

async function loadWorld() {
  const [{stadium},records] = await Promise.all([
    import('./pitch.js?v=10'),
    fetch('media/trajectories.json').then(r => r.json())
  ]);
  viewer = await stadium(stage,records,requestDraw,i => changeMode('single',i),fallback,cameras);
  if (mode !== 'single' || field) viewer.go(mode,field,true);
  if (!cameraDialog.open) viewer.render(time,performance.now(),playing);
  world.classList.add('ready');
  panel.classList.remove('loading');
  describeWorld();
  all('[data-mode]').forEach(b => b.onclick = () => changeMode(b.dataset.mode));
}

function startPlayback() {
  const motion = $('#motion');
  // A browser can suppress the next synthesized click immediately after a
  // swipe. Handle a stationary single tap once, leaving scroll and pinch alone.
  let tap;
  motion.addEventListener('touchstart', e => {
    tap = e.touches.length === 1 ? e.touches[0] : null;
  }, {passive:true});
  motion.addEventListener('touchcancel', () => { tap = null; });
  motion.addEventListener('touchend', e => {
    const start = tap, end = e.changedTouches[0];
    tap = null;
    if (!start || e.touches.length || !e.cancelable || start.identifier !== end.identifier ||
        Math.hypot(start.clientX-end.clientX,start.clientY-end.clientY)>8) return;
    e.preventDefault();
    motion.click();
  }, {passive:false});
  motion.onclick = () => {
    playing = !playing;
    last = 0;
    labelPlay($('#motion'),playing);
    if (cameraDialog.open) playCloseup();
    else requestDraw();
  };
  cycleSpeed($('#speed'),r => {
    rate = r;
    if (cameraDialog.open) closeup.playbackRate = rate*2;
  });
  $('#scrub').oninput = e => {
    playing = false;
    labelPlay($('#motion'),false);
    time = Number(e.target.value) / 1000;
    if (cameraDialog.open) {
      closeup.pause();
      closeup.currentTime = Math.min(time*2,7.999);
    }
    setProgress(time);
    requestDraw();
  };
  document.addEventListener('visibilitychange',() => {
    if (cameraDialog.open) return playCloseup();
    if (document.hidden) suspendWorld();
    last = 0;
    requestDraw();
  });
}

const titleZh = document.title;
function translate() {
  document.title = tr(titleZh,'RoboSoCo · Vision-Only Field Perception for Humanoid Soccer');
  showStudio();
  showKitChapter();
  describeWorld();
  $('#scrub').ariaLabel = tr('回放时间','Replay time');
  $('#speed').title = tr('切换播放速度','Playback speed');
  $('#nav').ariaLabel = tr('章节','Sections');
}
$('#language').onclick = () => {
  document.documentElement.lang = tr('en','zh-CN');
  remember('lang',tr('zh','en'));
  translate();
};
translate();

function followLink() {
  const target = resolveReplayLink();
  if (target?.id === 'kits' && params.has('kit')) {
    const chapter = chapters.find(button => button.dataset.scene === params.get('kit'));
    if (chapter) kitFilm.currentTime = Number(chapter.dataset.start);
  }
  if (target && target.id !== 'top') target.scrollIntoView({behavior:'instant'});
  markSection();
}
followLink();
addEventListener('hashchange', () => {
  if (['#experiment','#results','#net'].includes(location.hash)) followLink();
});
addEventListener('load', () => requestAnimationFrame(() => document.documentElement.classList.add('loaded')));

// A direct link to a film should not have to fetch the 3D scene first.
let started = false;
const lazyWorld = new IntersectionObserver(([entry]) => {
  last = 0;
  visible = entry.isIntersecting;
  if (!visible) return suspendWorld();
  if (!started) {
    started = true;
    startPlayback();
    loadWorld().catch(fallback);
  }
  requestDraw();
});
lazyWorld.observe(world);
