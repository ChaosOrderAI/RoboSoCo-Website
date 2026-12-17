const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const params = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const tr = (zh, en) => document.documentElement.lang === 'en' ? en : zh;
const signed = n => n > 0 ? '+' + n : String(n).replace('-', '−');
const pressed = (el, value) => el.setAttribute('aria-pressed', String(value));
function select(key, value) {
  for (const b of all('[data-' + key + ']')) pressed(b, b.dataset[key] === String(value));
}
function remember(key, value, hash = location.hash) {
  if (value == null) params.delete(key);
  else params.set(key, value);
  history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + hash);
}
function setProgress(range, output, time) {
  range.value = time * 1000;
  range.style.setProperty('--at', time * 25 + '%');
  output.textContent = time.toFixed(2) + ' / 4.00 s';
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
  ['hero_parallel_light', '同一屏幕查看 32 场并行仿真。选中一场，继续追踪每台机器人的动作。', 'Watch 32 simulations side by side. Select a pitch to inspect the players.'],
  ['showcase_studio_light', '回放单场比赛，把机器人看到的画面与场外视角对照。', 'Replay one match and compare a robot’s camera feed with the view from the stands.'],
  ['showcase_focus_dark', '将球场放大，观察抬脚、触球和支撑腿的变化。', 'Focus on the pitch to study a kick, the moment of contact and the supporting leg.'],
  ['showcase_tactical_svg', '切到俯视图，检查队友的相对位置和传球线路。', 'Switch to the tactical view to inspect team spacing and passing lanes.']
];
let view = 0;
function showStudio() {
  const [file,zh,en] = views[view];
  const picture = $('#studioImage');
  picture.src = 'media/' + file + '.jpg';
  picture.alt = 'Studio · ' + $('[data-view="' + view + '"]').innerText.slice(2).trim();
  $('#studioCopy').textContent = tr(zh, en);
  select('view', view);
}
all('[data-view]').forEach(b => b.onclick = () => { view = Number(b.dataset.view); showStudio(); });
$('#fleetOpen').onclick = () => $('#fleet').showModal();
$('#zoom').onclick = () => {
  const img = $('#lightbox img');
  img.src = $('#studioImage').src;
  img.alt = $('#studioImage').alt;
  $('#lightbox').showModal();
};
all('dialog').forEach(dialog => {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
});

const films = {
  team:['K1 向空当送出一脚球，T2 跑向四个黄点之间。慢放这一段，观察它在来球前如何调整脚步。','K1 passes into space. Watch T2 adjust its stride on the way to the four yellow markers in this slow-motion replay.'],
  touch:['左侧是场外视角，右侧同步展示头部与腰部相机的画面。片段选自历史配置下的一次连续颠球。','Follow a juggling streak from the sideline on the left and the head and waist cameras on the right. This clip comes from the earlier configuration.'],
  net:['球撞上柔性球网后，网面会向后拉伸。留意球网回弹时，球向哪里滚动。','The ball stretches the net of a portable training goal. Watch where it rolls when the net springs back.']
};
const reel = $('#reel');
const extension = reel.canPlayType('video/webm; codecs="vp9"') ? '.webm' : '.mp4';
let film = Object.hasOwn(films, params.get('film')) ? params.get('film') : 'team';
function describeFilm() {
  select('clip', film);
  $('#caption').textContent = tr(...films[film]);
  reel.ariaLabel = $('[data-clip="' + film + '"] strong[lang=' + tr('zh','en') + ']').textContent;
}
function switchFilm(play) {
  describeFilm();
  reel.poster = 'media/' + film + '.jpg';
  reel.src = 'media/' + film + extension;
  if (play) reel.play().catch(() => {});
}
all('[data-clip]').forEach(b => b.onclick = () => {
  film = b.dataset.clip;
  remember('film', film, '#film');
  switchFilm(true);
});
switchFilm(false);

const test = $('#trial'), baseline = $('#original video'), run = $('#run');
const tracks = [test, baseline];
const timestamps = {release:['出球','Release'],entry:['入区','In zone'],touch:['足触','Foot'],body:['身体触球','Body'],controlled:['控稳','Control']};
const data = fetch('media/test/timing.json').then(r => r.json());
let offset = Number(params.get('offset')), compare = false, speed = .5;
let timing, running = false, generation = 0, observer, frame;
const activeTracks = () => compare ? tracks : [test];
const clock = () => Math.min(4, test.currentTime || 0);
function showTime(time) {
  setProgress($('#testTime'), $('#simTime'), time);
  const buttons = all('.events button');
  const current = buttons.findLast(button => time + .001 >= Number(button.dataset.t));
  buttons.forEach(button => button.classList.toggle('current', button === current));
}
function describeTest() {
  const {result, events, reason} = timing.trials[offset];
  const body = reason === 'receiver_body_contact';
  $('#shift').textContent = signed(offset) + ' ms';
  $('#verdict').textContent = result
    ? tr('接稳', 'Controlled') + ' · ' + events.controlled.toFixed(2) + ' s'
    : body ? tr('身体触球，判定中断','Body contact') : tr('没有接到球','Missed pass');
  $('#detail').textContent = result
    ? tr('T2 在 ' + events.touch + ' 秒用脚接到球，从 ' + events.hold + ' 秒开始连续控稳。', 'T2 receives with a foot at ' + events.touch + ' s. Stable control begins at ' + events.hold + ' s.')
    : body ? tr('T2 先用脚碰到球，10 毫秒后球又碰到身体。','A foot touches the ball first. Body contact follows 10 ms later.')
    : tr('T2 提前 ' + Math.abs(offset) + ' 毫秒启动，球进了接球区，T2 错过了球。','T2 sets off ' + Math.abs(offset) + ' ms early. The ball arrives in the zone but T2 misses it.');
  const timeline = $('.events');
  timeline.replaceChildren();
  for (const [event, names] of Object.entries(timestamps)) {
    if (!events[event]) continue;
    const t = events[event], button = document.createElement('button');
    button.dataset.t = t;
    button.textContent = tr(...names);
    const stamp = document.createElement('small');
    stamp.textContent = t.toFixed(3) + ' s';
    button.append(stamp);
    button.onclick = () => seek(t);
    timeline.append(button);
  }
  showTime(clock());
  select('offset', offset);
  pressed($('#compare'),compare);
  $('#compare').textContent = compare ? tr('退出对比','End comparison') : offset === 0
    ? tr('对比晚启动 200 ms','Compare with +200 ms') : tr('与原时序对比','Compare with original');
  labelPlay(run, running);
}
function stop() {
  generation++;
  running = false;
  cancelAnimationFrame(frame);
  tracks.forEach(v => v.pause());
  labelPlay(run,false);
}
function seek(t) {
  stop();
  for (const video of activeTracks()) video.currentTime = t;
  showTime(t);
}
function tick() {
  if (!running) return;
  showTime(clock());
  if (compare && !test.seeking && !baseline.seeking && Math.abs(baseline.currentTime - clock()) > .055)
    baseline.currentTime = clock();
  frame = requestAnimationFrame(tick);
}
function play() {
  if (test.ended || clock() >= 3.99) seek(0);
  if (compare) baseline.currentTime = clock();
  const token = ++generation;
  running = true;
  labelPlay(run,true);
  cancelAnimationFrame(frame);
  tick();
  Promise.all(activeTracks().map(v => { v.playbackRate = speed; return v.play(); }))
    .catch(() => { if (generation === token) stop(); });
}
function setTrial(autoplay) {
  stop();
  $('#original').hidden = !compare;
  test.src = 'media/test/' + offset + extension;
  if (compare && !baseline.src) baseline.src = 'media/test/0' + extension;
  describeTest();
  if (autoplay) {
    const bounds = $('#runs').getBoundingClientRect();
    if (bounds.bottom > innerHeight - 45 || bounds.top < 60)
      $('.lab-tools').scrollIntoView({block:'start'});
    play();
  }
}
test.onended = () => { stop(); showTime(4); };
test.onclick = () => run.click();
baseline.onclick = () => run.click();
run.onclick = () => running ? stop() : play();
$('#testTime').oninput = e => seek(e.target.value / 1000);
cycleSpeed($('#slow'), rate => {
  speed = rate;
  tracks.forEach(v => v.playbackRate = speed);
});
function loadTests(records) {
  timing = records;
  if (!Object.hasOwn(timing.trials, offset)) offset = 0;
  compare = offset !== 0 && params.get('compare') === '1';
  setTrial(false);
  $('.try').onclick = () => {
    if (!viewer || mode === 'array') return;
    offset = viewer.offset(field);
    compare = offset !== 0;
    remember('offset',offset);
    remember('compare',compare ? 1 : null);
    setTrial(false);
  };
  all('[data-offset]').forEach(b => b.onclick = () => {
    offset = Number(b.dataset.offset);
    if (offset === 0) compare = false;
    remember('offset',offset,'#experiment');
    remember('compare',compare ? 1 : null);
    setTrial(true);
  });
  $('#compare').onclick = () => {
    compare = !compare;
    if (!offset && compare) offset = 200;
    remember('offset',offset,'#experiment');
    remember('compare',compare ? 1 : null);
    setTrial(true);
  };
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) { stop(); return; }
    if (!test.readyState && !running) {
      test.preload = 'auto';
      if (!reduced.matches) play();
    }
  }, {rootMargin:'0px 0px 150px 0px'});
  observer.observe($('#runs'));
}
data.then(loadTests).catch(() => {
  $('#detail').textContent = tr('无法加载回放，请刷新页面。', 'Replay unavailable. Reload to retry.');
});
new IntersectionObserver(([e]) => { if (!e.isIntersecting) reel.pause(); }).observe(reel);


// The viewer replays recorded poses. It does not run a simulator in the browser.
const world = $('#world'), stage = $('#stage'), panel = $('.hero-panel');
let viewer, visible = false, playing = !reduced.matches, rate = .5, time = 1.42;
let mode = 'single', field = 0, angleFrame = 0, last = 0;
const modes = {
  single:['异构双机传接','A pass between robots'],
  array:['32 场阵列','32 pitches'],
  chase:['跟随足球','Ball tracking'],
  top:['俯看接应路线','Passing lanes']
};
function describeWorld() {
  const grid = mode === 'array';
  world.dataset.view = mode;
  const offset = viewer?.offset(field) ?? 0;
  $('#viewTitle').textContent = tr(...modes[mode]);
  $('#sourceNote').textContent = grid
    ? tr('8 × 4　/　5 组录制动作循环展示', '8 × 4　/　5 REPEATED RUNS')
    : 'K1 × T2　/　' + signed(offset) + ' ms　/　3D REPLAY';
  $('#hint').textContent = grid ? tr('选择一块球场','Choose a pitch') : tr('拖动旋转球场','Drag to orbit');
  if (world.classList.contains('unavailable')) {
    $('#sourceNote').textContent = 'K1 × T2';
    $('#hint').textContent = tr('视频见传球实验', 'See experiment for video');
  }
  stage.ariaLabel = grid ? tr('方向键选择球场，回车进入','Choose a pitch with arrow keys, Enter to open') : tr('拖动或用方向键旋转','Drag or use arrow keys to rotate');
  labelPlay($('#motion'),playing);
  select('mode',mode);
}
function render(now) {
  angleFrame = 0;
  if (!visible || document.hidden || !viewer) return;
  const dt = last ? Math.min((now - last) / 1000,.25) : 0;
  last = now;
  if (playing && !viewer.dragging()) time = (time + dt * rate) % 4;
  const moving = viewer.render(time,now,playing);
  setProgress($('#scrub'),$('#clock'),time);
  if (moving || playing && !viewer.dragging()) requestDraw();
}
function requestDraw() {
  if (!angleFrame && visible && !document.hidden) angleFrame = requestAnimationFrame(render);
}
function changeMode(next, index = field) {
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
  viewer = null;
  panel.className = 'wide hero-panel fallback';
  world.classList.remove('ready');
  world.classList.add('unavailable');
  mode = 'single';
  describeWorld();
  stage.removeAttribute('tabindex');
  stage.replaceChildren();
}

Promise.all([import('./pitch.js?v=3'),data]).then(async ([{stadium},records]) => {
  viewer = await stadium(stage,records,requestDraw,i => changeMode('single',i),fallback);
  if (Object.hasOwn(modes,params.get('view'))) mode = params.get('view');
  const requested = Number(params.get('field'));
  if (Number.isInteger(requested) && requested>=1 && requested<=32) field = requested - 1;
  if (mode !== 'single' || field) viewer.go(mode,field,true);
  viewer.render(time,performance.now(),playing);
  world.classList.add('ready');
  panel.classList.remove('loading');
  describeWorld();
  all('[data-mode]').forEach(b => b.onclick = () => changeMode(b.dataset.mode));
  $('#motion').onclick = () => {
    playing = !playing;
    last = 0;
    labelPlay($('#motion'),playing);
    requestDraw();
  };
  cycleSpeed($('#speed'),r => { rate = r; });
  $('#scrub').oninput = e => {
    playing = false;
    labelPlay($('#motion'),false);
    time = Number(e.target.value) / 1000;
    setProgress($('#scrub'),$('#clock'),time);
    requestDraw();
  };
  new IntersectionObserver(([entry]) => {
    last = 0;
    visible = entry.isIntersecting;
    requestDraw();
  }).observe(world);
  document.addEventListener('visibilitychange',() => { last = 0; requestDraw(); });
}).catch(fallback);

function translate() {
  describeFilm();
  showStudio();
  describeWorld();
  if (timing) describeTest();
  $('#scrub').ariaLabel = tr('回放时间','Replay time');
  $('#testTime').ariaLabel = tr('实验时间','Trial time');
  $('#slow').title = $('#speed').title = tr('切换播放速度','Playback speed');
  $('#nav').ariaLabel = tr('章节','Sections');
  if (!timing) $('#compare').textContent = tr('与原时序对比','Compare with original');
}
$('#language').onclick = () => {
  document.documentElement.lang = tr('en','zh-CN');
  remember('lang',tr('zh','en'));
  translate();
};
translate();

// Keep browser fragment navigation instant while the initial layout settles.
addEventListener('load', () => requestAnimationFrame(() => document.documentElement.classList.add('loaded')));
// Settle shared section links once text and dimensions are available.
const target = location.hash;
if (links.some(a => a.hash === target) && target !== '#top') {
  let interacted = false;
  const cancel = () => { interacted = true; };
  for (const e of ['wheel','pointerdown','keydown']) addEventListener(e,cancel,{once:true,passive:true});
  Promise.allSettled([document.fonts.ready,data]).then(() => {
    if (!interacted && location.hash === target) $(target).scrollIntoView({behavior:'instant'});
  });
}
