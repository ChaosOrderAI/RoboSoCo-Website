"use strict";

// Recorded results from five shifts of the same receiver commands.
const trials = {
  "-200": [null, "接应者提前启动，没有接到球。", "The receiver moved too early and missed the ball."],
  "-80": [null, "球按时入区，接应者错过来球。", "The ball arrived on time but the receiver missed it."],
  "0": ["3.36", "原时序。2.852 秒首次足触，随后在区内控稳。", "Original timing. First foot contact at 2.852 s, then stable control."],
  "80": ["3.48", "2.882 秒首次足触，仍然在区内控稳。", "First foot contact at 2.882 s. Control was maintained in the zone."],
  "200": [null, "球撞到接应者身体，未通过足部接球判定。", "Body contact prevented a clean reception with the foot."]
};
const films = {
  team: ["00:13", "K1 出球，T2 接应。历史开环动作慢放，目标区判定见下方实验。", "K1 passes to T2. Slow replay of fixed commands. Explore the target-zone test below."],
  touch: ["00:09", "历史配置精选片段。左侧为观众视角，右侧为头部与腰部相机的 RGB 画面。", "Historical run. Spectator view on the left, head and waist RGB feeds on the right."],
  net: ["00:04", "便携小球门的物理演示。观察球入网后的形变与回弹。", "A portable training goal. Watch the net deform and recoil after impact."]
};
const find = selector => document.querySelector(selector);
const video = find("video");
const play = find("#play");
const ext = video.canPlayType('video/webm; codecs="vp9"') ? ".webm" : ".mp4";
video.controls = false;
play.hidden = false;
if (ext === ".mp4") video.src = "./media/team.mp4";
const language = find("#language");
let zh = navigator.language.toLowerCase().startsWith("zh");
let offset = "0";
let film = "team";

function refresh() {
  document.documentElement.lang = zh ? "zh-CN" : "en";
  const i = zh ? 1 : 2;
  const time = trials[offset][0];
  find("#outcome").classList.toggle("missed", !time);
  find("#verdict").textContent = time
    ? (zh ? "接稳" : "Controlled") + " · " + time + " s"
    : (zh ? "未接稳" : "No control");
  find("#detail").textContent = trials[offset][i];
  find("#caption").textContent = films[film][i];
  find("#time").textContent = films[film][0];
  video.setAttribute("aria-label", find('[data-clip="' + film + '"] strong[lang="' + (zh ? 'zh' : 'en') + '"]').textContent);
}

language.onclick = () => {
  zh = !zh;
  refresh();
};

function select(selector, onChange) {
  const buttons = document.querySelectorAll(selector);
  for (const button of buttons) {
    button.onclick = () => {
      for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
      onChange(button.dataset);
      refresh();
    };
  }
}
select("[data-offset]", data => { offset = data.offset; });
select("[data-clip]", data => {
  if (film !== data.clip) {
    film = data.clip;
    video.poster = "./media/" + film + ".jpg";
    video.src = "./media/" + film + ext;
  }
  startFilm();
});

function startFilm() {
  play.hidden = true;
  video.controls = true;
  video.play().catch(error => {
    if (error.name !== "AbortError" && error.name !== "NotAllowedError") {
      find("#caption").textContent = zh ? "无法播放此回放，请检查网络或浏览器的视频支持。" : "Playback failed. Check your connection or browser’s video support.";
    }
  });
}
play.onclick = startFilm;
refresh();
