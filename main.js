import {vision,offset} from './vision.js?v=7';

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const tr = (zh, en) => document.documentElement.lang === 'en' ? en : zh;

const pressed = (el, value) => el.setAttribute('aria-pressed', String(value));
function select(key, value) {
  for (const b of all('button[data-' + key + ']')) pressed(b, b.dataset[key] === String(value));
}
function remember(key, value, hash = location.hash) {
  if (value == null) params.delete(key);
  else params.set(key, value);
  history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + hash);
}
function menu(open) {
  $('#menu').setAttribute('aria-expanded', String(open));
  $('#nav').classList.toggle('open', open);
}
const trigger = $('#menu'), nav = $('#nav');
trigger.onclick = () => {
  const open = !nav.classList.contains('open');
  menu(open);
  if (open) nav.querySelector('a').focus({preventScroll:true});
};
document.addEventListener('click', e => { if (!trigger.contains(e.target)) menu(false); });
document.addEventListener('focusin', e => {
  if (nav.classList.contains('open') && !nav.contains(e.target) && !trigger.contains(e.target)) menu(false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !nav.classList.contains('open')) return;
  menu(false);
  trigger.focus({preventScroll:true});
});
matchMedia('(max-width:760px)').addEventListener('change',()=>menu(false));
const links = all('nav a');
nav.addEventListener('keydown',e=>{
  if (!nav.classList.contains('open') || e.key !== 'Tab') return;
  const boundary = e.shiftKey ? links[0] : links[links.length-1];
  if (e.target !== boundary) return;
  e.preventDefault();
  menu(false);
  (e.shiftKey ? trigger : $('#language')).focus({preventScroll:true});
});
function atPageEnd() {
  return scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
}
function markSection() {
  const current = atPageEnd() ? links[links.length-1] : links.findLast(link => $(link.hash).getBoundingClientRect().top < innerHeight * .36);
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
addEventListener('scroll', markSection, {passive:true});
addEventListener('resize', markSection);
new ResizeObserver(markSection).observe(document.body);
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
const zoom = $('#zoom'), studioImage = $('#studioImage');
function studioState(state) {
  zoom.disabled = state === 'loading';
  zoom.dataset.state = state;
  zoom.querySelector('.retry').hidden = state !== 'error';
  studioImage.hidden = state === 'error';
}
studioImage.onload = () => studioState('ready');
studioImage.onerror = () => studioState('error');
function showStudio() {
  const [file,zh,en] = views[view];
  const picture = $('#studioImage');
  const src = 'media/' + file + '.jpg';
  if (studioVisible && picture.getAttribute('src') !== src) {
    studioState('loading');
    picture.src = src;
  }
  picture.alt = tr(zh, en);
  $('#studioCopy').textContent = tr(zh, en);
  select('view', view);
}
all('#studio [data-view]').forEach(b => b.onclick = () => { view = Number(b.dataset.view); showStudio(); });
$('#fleetOpen').onclick = () => $('#fleet').showModal();
zoom.onclick = () => {
  if (zoom.dataset.state === 'error') {
    studioState('loading');
    studioImage.src = studioImage.src;
    return;
  }
  if (!studioImage.naturalWidth) return;
  const img = $('#lightbox img');
  img.src = $('#studioImage').src;
  img.alt = $('#studioImage').alt;
  $('#lightbox').showModal();
};
all('dialog').forEach(dialog => {
  if (dialog.id !== 'cameraDialog') {
    dialog.addEventListener('toggle',()=>inView.forEach(syncReplay));
  }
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
});
players.forEach(video=>posters.observe(video));
const inView = new Set();
const playbackThreshold = .2;
function syncReplay(video) {
  if (document.pictureInPictureElement === video) return;
  if (document.hidden || $('dialog[open]') || video.dataset.failed || !inView.has(video)) {
    video.pause();
    return;
  }
  video.muted = true;
  video.play().catch(error => {
    // Scrolling away can cancel play(). Native controls remain available
    // if the device blocks autoplay.
    if (!video.dataset.failed && error.name !== 'AbortError' && error.name !== 'NotAllowedError') {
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
// Native media may reject one format and then play another. Show recovery
// only after the browser has exhausted all sources or decoding itself failed.
for (const video of players) {
  const sources = [...video.querySelectorAll('source')];
  const failed = new Set();
  const recovery = document.createElement('button');
  recovery.className = 'media-retry';
  recovery.hidden = true;
  recovery.innerHTML = '<span lang="zh">回放加载失败，点击重试</span><span lang="en">Replay unavailable. Try again</span>';
  const wrapper = document.createElement('div');
  wrapper.className = 'replay-media';
  video.before(wrapper);
  wrapper.append(video,recovery);
  function setFailed(value) {
    if (value) video.dataset.failed = 'true';
    else delete video.dataset.failed;
    recovery.hidden = !value;
    video.controls = !value;
    if (video === kitFilm) {
      for (const tab of chapters) {
        tab.disabled = value;
        if (value) tab.removeAttribute('aria-current');
      }
      kitStage.hidden = $('#kitsNote').hidden = value;
    }
  }
  video.addEventListener('error',()=>setFailed(true));
  for (const source of sources) source.addEventListener('error',()=>{
    failed.add(source);
    // A browser can coalesce source errors and emit just the final one.
    if (video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE ||
        failed.size === sources.length) setFailed(true);
  });
  recovery.onclick = ()=>{
    failed.clear();
    setFailed(false);
    video.load();
    if (video === kitFilm) showKitChapter();
    syncReplay(video);
    video.focus({preventScroll:true});
  };
}
function showKitChapter() {
  if (kitFilm.dataset.failed) return;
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
const world = $('#world'), stage = $('#stage');
let viewer, visible = false, time = reduced.matches ? 1.42 : 0;
let mode = params.get('view') === 'array' ? 'array' : 'chase';
let field = 0, angleFrame = 0, last = 0;
const cameras = vision(requestDraw, trial =>
  visible && !document.hidden && !cameraDialog.open && !reduced.matches &&
  !world.classList.contains('unavailable') && mode === 'chase' && trial === offset(field));
const requested = Number(params.get('field'));
if (Number.isInteger(requested) && requested>=1 && requested<=32) field = requested - 1;

function suspendWorld() {
  cameras.pause();
  viewer?.suspend();
}
function describeWorld() {
  const grid = mode === 'array';
  world.dataset.view = mode;
  $('#views').ariaLabel = tr('球场视角','Pitch view');
  $('[data-mode="chase"]').title = tr('追踪球','Follow ball');
  $('[data-mode="array"]').title = tr('多场','Multiple pitches');
  if (world.classList.contains('unavailable')) return;
  stage.ariaLabel = grid ? tr('方向键选择球场，回车进入','Choose a pitch with arrow keys, Enter to open') : tr('拖动或用方向键旋转','Drag or use arrow keys to rotate');
  stage.title = grid ? tr('选择一块球场','Choose a pitch') : tr('拖动旋转球场','Drag to orbit');
  select('mode',mode);
}
// The overview, paired feeds and full-size cameras all run at real time.
const feeds = all('#eyes .enlarge');
const headKeys = ['k1','t2'];
function playCloseup() {
  if (document.hidden) return closeup.pause();
  closeup.play().catch(error=>{
    if (error.name !== 'AbortError' && cameraDialog.open) cameraDialog.querySelector('[role=status]').hidden = false;
  });
}
function openCamera(index) {
  const feed = feeds[index];
  if (cameraDialog.open && closeup.src===feed.dataset.src) return;
  if (!cameraDialog.open) {
    suspendWorld();
    cameraDialog.showModal();
    inView.forEach(syncReplay);
  } else if (closeup.readyState) {
    time = closeup.currentTime % 4;
  }
  select('camera',headKeys[index]);
  closeup.ariaLabel = headKeys[index].toUpperCase()+' '+tr('头部相机','Head camera');
  cameraDialog.querySelector('[role=status]').hidden = true;
  closeup.poster = feed.querySelector('canvas').toDataURL('image/jpeg',.9);
  closeup.src = feed.dataset.src;
  closeup.currentTime = time;
  playCloseup();
}
feeds.forEach((feed,i)=>feed.onclick = ()=>openCamera(i));
all('[data-camera]').forEach((tab,i)=>tab.onclick = ()=>openCamera(i));
closeup.onerror = ()=>{
  if (cameraDialog.open) cameraDialog.querySelector('[role=status]').hidden = false;
};
cameraDialog.addEventListener('close',()=>{
  if (closeup.readyState || closeup.seeking) time = closeup.currentTime % 4;
  closeup.pause();
  closeup.removeAttribute('src');
  closeup.removeAttribute('poster');
  closeup.load();
  inView.forEach(syncReplay);
  last = 0;
  requestDraw();
});
function render(now) {
  angleFrame = 0;
  if (!visible || document.hidden || cameraDialog.open || world.classList.contains('unavailable')) return;
  const playing = !reduced.matches;
  // Use the presentation timestamp. Neither video decoding nor a dropped
  // WebGL submission should advance or rewind the spectator camera.
  if (playing && last) time = (time + Math.max(0,now-last)/1000) % 4;
  // Do not seek past the first camera keyframe before anything is visible.
  // Once either stream starts, the original playback clock runs independently.
  last = viewer || !document.getElementById('eyes').hidden ? now : 0;
  const show = mode === 'chase';
  if (show) cameras.sync(offset(field),time,playing);
  if (!viewer) cameras.draw(time,show);
  const moving = viewer?.render(time,now,playing);
  if (moving || playing) requestDraw();
}
function requestDraw() {
  if (!angleFrame && visible && !document.hidden) angleFrame = requestAnimationFrame(render);
}
function changeMode(next, index = field) {
  if (next === mode && index === field) return;
  if (next === 'array') cameras.pause();
  if (mode === 'array') time = viewer.localTime(index,time);
  if (next === 'array') time = viewer.arrayTime(index,time);
  field = index;
  mode = next;
  remember('view',mode === 'chase' ? null : mode,'');
  remember('field',field ? field+1 : null);
  viewer.go(mode,index,reduced.matches);
  describeWorld();
  requestDraw();
}
function fallback() {
  suspendWorld();
  viewer = null;
  $('#eyes').hidden = true;
  world.classList.remove('ready');
  world.classList.add('unavailable');
  stage.hidden = true;
  stage.removeAttribute('tabindex');
  stage.removeAttribute('title');
  stage.removeAttribute('aria-label');
  stage.replaceChildren();
}

async function loadWorld() {
  const probe = window.roboSoCoPerf;
  if (probe) probe.engineRequested = performance.now();
  const {stadium} = await import('./pitch.js');
  if (probe) probe.engineReady = performance.now();
  const fullReplay = mode === 'array' || offset(field) !== 0;
  viewer = await stadium(stage,requestDraw,i => changeMode('chase',i),fallback,cameras,fullReplay);
  viewer.go(mode,field,true);
  if (!cameraDialog.open) {
    if (reduced.matches && mode === 'chase') cameras.sync(offset(field),time,false);
    viewer.render(time,performance.now(),!reduced.matches);
  }
  world.classList.add('ready');
  describeWorld();
  let intent = 0;
  all('[data-mode]').forEach(b => {
    const next = b.dataset.mode;
    if (next === 'array') {
      const warm = () => viewer?.loadVariants().catch(()=>{});
      b.onpointerenter = b.onfocus = warm;
    }
    b.onclick = async () => {
      const id = ++intent;
      if (next === 'array') {
        b.setAttribute('aria-busy','true');
        b.title = tr('加载多场回放','Loading pitches');
        try {
          await viewer.loadVariants();
          b.title = tr('多场','Multiple pitches');
        }
        catch {
          b.title = tr('加载失败，点击重试','Load failed, click to retry');
          return;
        } finally { b.removeAttribute('aria-busy'); }
      }
      if (viewer && id === intent) changeMode(next);
    };
  });
}

function startPlayback() {
  reduced.addEventListener('change',()=>{
    last = 0;
    requestDraw();
  });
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
  $('#nav').ariaLabel = tr('章节','Sections');
  markSection();
}
$('#language').onclick = () => {
  const keepEnd = atPageEnd();
  document.documentElement.lang = tr('en','zh-CN');
  remember('lang',tr('zh','en'));
  translate();
  if (keepEnd) {
    // Translated labels can change the height of the final section.
    scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'});
    markSection();
  }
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

// Direct film links skip optional scene requests and WebGL startup.
let started = false;
let lazyWorld;
async function updateVisibility([entry]) {
  const shown = entry.isIntersecting && entry.intersectionRatio >= .002;
  if (shown === visible) return;
  visible = shown;
  last = 0;
  if (!visible) return suspendWorld();
  if (!started) {
    await window.roboSoCoOpening;
    if (!visible || started) return;
    started = true;
    startPlayback();
    // Begin the shared 60 Hz stream before the dynamic import. Never
    // gate either playback or the first camera frame on model loading.
    if (mode === 'chase') cameras.sync(offset(field),time,!reduced.matches);
    loadWorld().catch(fallback);
  }
  requestDraw();
}
function observeWorld() {
  lazyWorld?.disconnect();
  lazyWorld = new IntersectionObserver(updateVisibility,{
    rootMargin: '-' + $('header').offsetHeight + 'px 0px 0px',
    threshold: .002
  });
  lazyWorld.observe(world);
}
new ResizeObserver(observeWorld).observe($('header'));
