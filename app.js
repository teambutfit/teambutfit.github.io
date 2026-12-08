// 팀버핏 SOP 위키(12/8 옛 이름 TB 위키에서 바꿈) 웹: 검색 · 문서 읽기 · 쓰기(새 문서·수정·삭제) · 구글 로그인. 설계: TB_WIKI_웹_설계.md
(function () {
  "use strict";
  // (12/3 z2) 짝 맞추기: index.html은 기기에 최대 10분(카톡 등 앱 안 브라우저는 더 오래) 남고 app.js는 매번 새로 받음.
  // 둘의 배포 번호가 다르면 화면 틀(옛 index)과 동작(새 app)이 섞여 깨짐 → 한 번만 index를 새 주소로 다시 받음. 배포 때 tb-ver와 이 값을 같이 올림
  var APP_VER = "1208s";
  try {
    var vm = document.querySelector('meta[name="tb-ver"]'), vu = new URL(location.href);
    if (!vm || vm.content !== APP_VER) {
      var vk = "tbw_vr_" + APP_VER;
      if (!sessionStorage.getItem(vk)) { sessionStorage.setItem(vk, "1"); vu.searchParams.set("v", APP_VER); location.replace(vu.toString()); return; }
    } else if (vu.searchParams.has("v")) { vu.searchParams.delete("v"); history.replaceState(history.state, "", vu.pathname + vu.search + vu.hash); }
  } catch (e) {}
  var API = "https://script.google.com/macros/s/AKfycbx1cyW3A7mH1uV_fGaE3WZkbq52VRRdGrIPuFqe-3uBCmKPVbwlBFIq7BICj6Yl-n4/exec";
  var esc = NFM.esc, $ = function (id) { return document.getElementById(id); };
  var S = { docs: [], user: null, cfg: {}, t: store("tbw_t") || "", opts: null, docCache: {}, ready: false };

  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; }

  // ── 서버 부르기 ────────────────────────────────────────────────
  // 본문을 글자(text/plain)로 보내 브라우저의 사전 확인 요청을 피함(Apps Script가 그 요청을 못 받음)
  function api(a, body, again) {
    body = body || {}; body.a = a; body.t = S.t;
    return fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body), redirect: "follow" })
      .then(function (r) { return r.json(); })
      // 구글 서버가 가끔 오류 화면을 돌려줌 → 읽기 요청은 한 번 더 시도(쓰기는 두 번 들어갈 수 있어 다시 하지 않음)
      .catch(function (e) { if (!again && /^(list|doc|meta|search|misses)$/.test(a)) return new Promise(function (ok) { setTimeout(ok, 600); }).then(function () { return api(a, body, true); }); throw new Error("서버에 닿지 못했어요. 잠시 뒤 다시 해 주세요."); })
      .then(function (j) { if (!j.ok) { var e = new Error(j.message || "요청을 처리하지 못했어요"); e.kind = j.error; throw e; } return j; });
  }
  // (12/2) 대문 기기 캐시: 마지막으로 받은 목록·인기·최근을 로그인 상태·등급별 키에 둠 → 열자마자 그리고, 서버 답이 오면 바꿔 끼움
  // 비로그인·회사 밖 계정 키에는 1등급·임시 저장 문서를 넣지 않음(서버도 빼지만 기기에서 한 번 더 거름)
  function hkey(lv, on) { return "tbw_h_" + (on ? "u" + lv : "p"); }
  function saveHome() {
    var lv = S.user ? S.user.level : 0, docs = S.docs, ok = {};
    if (lv < 2) docs = docs.filter(function (d) { return d.grade !== "1" && d.status !== "임시 저장"; });
    docs.forEach(function (d) { ok[d.id] = 1; });
    var f = function (l) { return (l || []).filter(function (x) { return ok[x.id]; }); };
    store(hkey(lv, !!S.user), JSON.stringify({ docs: docs, popular: f(S.popular), recent: f(S.recent), pq: S.pq || [], at: Date.now() }));
  }
  function dropUserHome() { [1, 2, 3].forEach(function (n) { store(hkey(n, true), null); }); }
  // index.html이 app.js를 받기 전에 먼저 보낸 첫 목록 요청이 있으면 그 답을 씀(같은 주소·같은 로그인일 때만)
  function loadList(first) {
    var pre = first && window.TBW_PRE && TBW_PRE.api === API && TBW_PRE.t === S.t ? TBW_PRE.p : null; window.TBW_PRE = null;
    return (pre ? pre.then(function (j) { if (!j || !j.ok) throw 0; return j; }).catch(function () { return api("list"); }) : api("list")).then(function (j) {
      S.docs = j.docs || []; S.user = j.user; S.cfg = j.cfg || {}; S.ready = true; store("tbw_lv", j.user ? String(j.user.level) : null);
      S.popular = j.popular || []; S.recent = j.recent || []; S.pq = j.pq || []; S.pqAt = Date.now(); S.homeAt = Date.now(); S.body = {}; if (typeof j.contrib === "number") S.contrib = j.contrib; if (typeof j.people === "number") S.people = j.people; if (j.map) S.map = j.map;
      if (S.t && !j.user) { S.t = ""; store("tbw_t", null); dropUserHome(); }   // 로그인 기한이 끝남
      saveHome();
      drawUser(); favSync(); drawCount();
    });
  }

  // ── 검색 ──────────────────────────────────────────────────────
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  function cho(s) { var r = ""; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i) - 44032; r += (c >= 0 && c < 11172) ? CHO[Math.floor(c / 588)] : s[i]; } return r; }
  function norm(s) { return String(s || "").replace(/\s+/g, "").toLowerCase(); }
  function search(q) {
    var k = norm(q); if (!k) return [];
    var only = /^[ㄱ-ㅎ]+$/.test(k), hits = [];
    S.docs.forEach(function (d) {
      var t = norm(d.title), a = norm(d.alias), sc = only ? (cho(t).indexOf(k) >= 0 ? 3 : cho(a).indexOf(k) >= 0 ? 1 : 0)
        : (t.indexOf(k) === 0 ? 4 : t.indexOf(k) > 0 ? 3 : a.indexOf(k) >= 0 ? 2 : norm(d.kind).indexOf(k) >= 0 ? 1 : 0);
      if (sc) hits.push([sc, d]);
    });
    hits.sort(function (x, y) { return y[0] - x[0] || (x[1].title < y[1].title ? -1 : 1); });
    return hits.map(function (h) { return h[1]; });
  }
  // 본문 검색: 서버가 그 사람이 볼 수 있는 문서 안에서만 찾아 걸린 문장 한 줄씩 돌려줌. 결과는 검색어별로 기억
  // 못 찾은 검색어는 서버가 숫자만 기록(log). 같은 말은 한 번만 보냄
  var logged = {};
  function bodySearch(term) {
    var k = norm(term); if (!k) return Promise.resolve([]);
    if (S.body && S.body[k]) return Promise.resolve(S.body[k]);
    var log = !logged[k]; logged[k] = 1;
    return api("search", { q: term, log: log }).then(function (j) {
      var list = (j.hits || []).filter(function (h) { return docById(h.id); });
      (S.body = S.body || {})[k] = list; return list;
    });
  }
  function hl(h) { var s = String(h.s || ""), a = h.h || [0, 0]; return esc(s.slice(0, a[0])) + "<b>" + esc(s.slice(a[0], a[1])) + "</b>" + esc(s.slice(a[1])); }
  function docById(id) { for (var i = 0; i < S.docs.length; i++) if (S.docs[i].id === id) return S.docs[i]; return null; }
  function hex(u) { var m = String(u || "").split(/[?#]/)[0].replace(/-/g, "").match(/[0-9a-f]{32}/gi); return m ? m[m.length - 1].toLowerCase() : ""; }
  // Notion 주소가 위키 문서를 가리키면 위키 안에서 열기
  function linkTo(u) {
    if (!/notion\.(so|com|site)/i.test(u)) return null;
    var h = hex(u); if (!h) return null;
    for (var i = 0; i < S.docs.length; i++) if (S.docs[i].id === h || hex(S.docs[i].src) === h) return "#/d/" + S.docs[i].id;
    return null;
  }
  // 블로그(단 HOME)로 가는 줄·방문자 카운터는 위키에서 숨김
  var NOPT = { link: linkTo, skipEmbed: function (u) { return /dan-butfit\.github\.io\/danhome/.test(u); },
    skipPara: function (t) { return /4236c4cd1aa28167be3df7599acbf72b/.test(t || ""); } };

  // ── 화면 틀 ────────────────────────────────────────────────────
  var main = $("main"), q = $("q"), dd = $("dd"), sel = -1;
  // (12/3 z8 단 쌤) 대문: 검색 펼침이 열리고 닫힐 때 아래 버튼(버핏볼트·글쓰기)이 펼침 높이만큼 같이 부드럽게 내려가고 올라옴
  function ddPush() { var s = document.querySelector(".hsrch"); if (!s) return; var on = dd.style.display === "block" && !!dd.closest(".hsrch"); s.style.setProperty("--ddh", on ? dd.offsetHeight + "px" : "0px"); s.classList.toggle("dd-on", on); }
  try { new MutationObserver(ddPush).observe(dd, { attributes: true, attributeFilter: ["style"], childList: true }); } catch (e) {}
  function badge(d) { return d.kind || ""; }
  function lock(d) { return d.grade === "1" ? " 🔒" : ""; }
  function hq() { return ' data-hq="' + esc(q.value.trim()) + '"'; }
  function row(d) {
    return '<a class="it" role="option" href="#/d/' + d.id + '"' + hq() + '><span class="it-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + (d.status && d.status !== "SOP" ? ' <em class="st">' + esc(d.status) + "</em>" : "") + '</span><span class="k">' + esc(badge(d)) + "</span></a>";
  }
  function bodyRow(h) {
    var d = docById(h.id);
    return '<a class="it it-b" role="option" href="#/d/' + d.id + '"' + hq() + '><span class="it-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + '</span><span class="it-s">' + hl(h) + "</span></a>";
  }
  var bodyTimer = null;
  function suggest() {
    var term = q.value, k = norm(term), hits = search(term).slice(0, 6); sel = -1;
    clearTimeout(bodyTimer);
    if (!k) { drawRecent(); return; }
    var shown = {}; hits.forEach(function (d) { shown[d.id] = 1; });
    function draw(body) {
      var more = (body || []).filter(function (h) { return !shown[h.id]; }).slice(0, 5);
      dd.innerHTML = hits.map(row).join("") +
        (more.length ? '<div class="dd-h">본문에서</div>' + more.map(bodyRow).join("")
          : !hits.length ? '<div class="em">' + (!S.ready || !body ? (S.ready ? "본문에서 찾는 중…" : "불러오는 중…") : "찾는 문서가 없어요" + (isStaff() ? " " + askBtn("볼트에게 물어볼까요?", "ask-l") : "")) + "</div>" : "");
      dd.style.display = "block";
    }
    var cached = S.body && S.body[k];
    draw(cached || null);
    if (cached || !S.ready) return;
    // 입력을 잠깐(0.4초) 멈추면 본문에서도 찾음
    bodyTimer = setTimeout(function () {
      bodySearch(term).then(function (list) { if (norm(q.value) === k && dd.style.display !== "none") { var s0 = sel; draw(list); sel = s0; mark(); } })
        .catch(function () { if (norm(q.value) === k && !hits.length) draw([]); });
    }, 250);
  }
  // (12/2 r) 실시간 인기 검색어: 검색창이 비어 있을 때 최근 7일 많이 찾은 말 10개. 누르면 바로 검색. 데이터가 없으면 목록 없음
  // 옛 '최근 검색어'(기기 기록)는 없앰 → 남아 있던 기록도 지움
  store("tbw_rq", null);
  // (12/8 단 쌤 "검색어 순위는 실제 존재하는 문서를 기준으로. 그냥 검색만 했던 단어 등은 보이지 않게") 지금 볼 수 있는 문서의 제목·다른 이름과 맞는 검색어만
  // 검색어 → 그 말이 가리키는 문서 하나(제목·다른 이름이 같으면 그 문서, 아니면 걸리는 문서가 딱 하나일 때만). '팀버핏'처럼 여러 문서에 걸리는 말·문서가 없는 말은 버림
  function pqDoc(t) {
    var k = norm(t), hit = []; if (!k) return null;
    for (var i = 0; i < (S.docs || []).length; i++) {
      var d = S.docs[i]; if (d.status === "보관됨") continue;
      var a = norm(d.title), b = norm(d.alias);
      if (a === k || (b && ("," + b + ",").indexOf("," + k + ",") >= 0)) return d;
      if ((a && (a.indexOf(k) >= 0 || k.indexOf(a) >= 0)) || (b && b.indexOf(k) >= 0)) hit.push(d);
    }
    return hit.length === 1 ? hit[0] : null;
  }
  // 순위 = 문서 단위: 같은 문서를 가리키는 검색어('셀레'·'셀레브레이션')는 한 줄로, 먼저(많이) 찾은 순서대로
  function pqList() { var seen = {}, out = []; (S.pq || []).forEach(function (t) { var d = typeof t === "string" && t ? pqDoc(t) : null; if (d && !seen[d.id]) { seen[d.id] = 1; out.push(d); } }); return out.slice(0, 10); }
  function pqClock() { if (!S.pqAt) return ""; var d = new Date(S.pqAt); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2) + " 기준"; }
  function pqHtml(l, enter) {   // (12/2 w) 맥박 점 + 기준 시각 + (열릴 때만) 1위부터 차례로 올라옴
    return '<div class="dd-h pq-h"><i class="pq-live" aria-hidden="true"></i><span>실시간 인기 검색어</span><time class="pq-t">' + pqClock() + "</time></div>" +
      // (12/3 z3) 한 단(묶음 div만 남김)
      '<div class="pq-g" style="--rows:' + Math.max(1, Math.ceil(l.length / 2)) + '">' +
      l.map(function (d, i) { return '<a class="it pq' + (enter ? " pq-in" : "") + '" style="--i:' + i + '" role="option" href="#/d/' + d.id + '"><span class="pq-n">' + (i + 1) + '</span><span class="it-t">' + esc(d.title) + "</span></a>"; }).join("") + "</div>";
  }
  function drawRecent() {
    var l = pqList(); sel = -1;
    var f = ddFoot();
    if ((!l.length && !f) || document.activeElement !== q) { dd.style.display = "none"; return; }
    var was = dd.style.display === "block" && !!dd.querySelector(".pq-h");   // 이미 열려 있으면 다시 올라오게 하지 않음
    dd.innerHTML = (l.length ? pqHtml(l, !was) : "") + f;
    dd.style.display = "block";
  }
  // 열려 있는 동안 60초마다 다시 받아 순위가 바뀐 줄만 굴러가듯 바뀜. 같으면 기준 시각만 갱신(서버는 5분 캐시 그대로)
  function pqPoll() {
    if (document.hidden || dd.style.display !== "block" || !dd.querySelector(".pq-h") || q.value.trim() || !S.ready) return;
    var old = pqList();
    api("home").then(function (j) {
      S.popular = j.popular || []; S.recent = j.recent || []; S.pq = j.pq || []; S.pqAt = Date.now(); S.homeAt = Date.now();
      if (dd.style.display !== "block" || !dd.querySelector(".pq-h") || q.value.trim()) return;
      var l = pqList(), tm = dd.querySelector(".pq-t");
      if (l.map(function (d) { return d.id; }).join("\n") === old.map(function (d) { return d.id; }).join("\n")) { if (tm) tm.textContent = pqClock(); return; }
      var before = {}; [].forEach.call(dd.querySelectorAll(".pq"), function (el) { before[el.querySelector(".it-t").textContent] = el.getBoundingClientRect().top; });
      dd.innerHTML = pqHtml(l, false) + ddFoot(); sel = -1;
      if (still) return;
      [].forEach.call(dd.querySelectorAll(".pq"), function (el) {
        var t0 = before[el.querySelector(".it-t").textContent];
        if (t0 == null) el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "ease-out" });
        else { var dy = t0 - el.getBoundingClientRect().top; if (dy) el.animate([{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], { duration: 360, easing: "cubic-bezier(.2,.7,.2,1)" }); }
      });
    }).catch(function () {});
  }
  setInterval(pqPoll, 60000);
  // 검색어 기록(서버는 검색어·날짜별 횟수만 셈). 결과 화면을 열거나 제안·결과에서 문서를 누를 때, 같은 말은 한 번만
  var qLogged = {};
  function rqSave(t) { t = String(t || "").replace(/\s+/g, " ").trim().slice(0, 30); var k = norm(t); if (k.length < 2 || qLogged[k]) return; qLogged[k] = 1; api("qlog", { q: t }).catch(function () {}); }
  function mark() { [].forEach.call(dd.querySelectorAll(".it"), function (el, i) { el.classList.toggle("on", i === sel); }); }
  q.addEventListener("input", suggest);
  q.addEventListener("focus", suggest);
  // (12/3 o) 한글 조합 중 Enter: 바로 검색하면 결과 화면이 검색창 값을 다시 쓴 뒤 조합 끝 글자가 한 번 더 들어감('팀버핏핏').
  // 조합 중이면 표시만 해 두고, 조합이 끝난 뒤(compositionend) 검색
  var qEnter = false;
  function qGo() { var a = dd.querySelectorAll(".it"); q.blur(); dd.style.display = "none"; if (sel >= 0 && a[sel]) { hlFrom(a[sel]); go(a[sel].getAttribute("href")); } else if (norm(q.value)) go("#/s/" + encodeURIComponent(q.value.trim())); }
  q.addEventListener("compositionend", function () { if (qEnter) { qEnter = false; setTimeout(qGo, 0); } });
  q.addEventListener("keydown", function (e) {
    var a = dd.querySelectorAll(".it");
    if (e.key === "Enter" && e.isComposing) { qEnter = true; setTimeout(function () { if (qEnter) { qEnter = false; qGo(); } }, 300); return; }   // compositionend가 안 오는 브라우저 대비
    if (e.key === "ArrowDown" && a.length) { sel = Math.min(sel + 1, a.length - 1); mark(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && a.length) { sel = Math.max(sel - 1, 0); mark(); e.preventDefault(); }
    else if (e.key === "Enter") { e.preventDefault(); qEnter = false; qGo(); }
    else if (e.key === "Escape") { dd.style.display = "none"; }
  });
  document.addEventListener("click", function (e) { if (!e.target.closest(".sb, #sbtn")) dd.style.display = "none"; });

  function setMode(m) { document.body.className = m; window.scrollTo(0, 0); if (window.topChk) window.topChk(); }
  function title(t) { document.title = t ? t + " · 팀버핏 SOP 위키" : "팀버핏 SOP 위키"; }
  function note(msg, kind) { return '<p class="state' + (kind ? " " + kind : "") + '">' + esc(msg) + "</p>"; }
  function fmtDate(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  // 쓰기: 문단 편집·새 문서·보관은 편집 권한(level 3)에게만(12/1 밤). 옛 원문 편집 화면(#/e/)은 없앰
  function canEdit() { return !!S.user && S.user.level >= 2; }   // 보관·제보 목록 = 버핏서울 계정(12/2 등급 개편)
  function canWrite() { return !!S.user; }   // (12/2) 새 문서 = 로그인한 누구나. 회사 밖 계정은 등급 3·임시 저장 고정(서버도 같은 규칙)

  // ── 화면: 첫 화면 · 검색 결과 ───────────────────────────────────
  // 대문 버튼(12/2): 버핏서울 계정(level 2 이상)에게만. 볼트에게 물어보기 = Slack 볼트 봇 대화창, 버핏볼트 열기 = ERP
  var VOLT_SLACK = "https://butfitseoul.slack.com/app_redirect?channel=U09LY06TVU4", VOLT_ERP = "https://erp.butfitvolt.com";
  function isStaff() { return !!S.user && S.user.level >= 2; }
  function askBtn(label, cls) { return '<a class="' + (cls || "gb") + '" href="' + VOLT_SLACK + '" target="_blank" rel="noopener" data-ask="1">' + label + "</a>"; }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-ask]"); if (!a) return;
    var t = (a.getAttribute("data-q") || q.value || "").trim();   // 새 탭은 그대로 열고, 검색창 글은 복사
    if (t && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast("질문이 복사됐어요. 붙여넣어 보내세요"); }, function () {});
  });
  // 대문 카운터(12/2 x): 'SOP N개 · 기여 N회'. SOP = 등급 2·3, 기여 = 서버가 센 합계 하나. 누적, 움직임 없음. 지난번 값은 기기에 기억
  function drawCount() {
    var el = $("hcnt");   // (12/3 x) 대문 검색 상자가 열리면 그 아래 진한 띠(.dd-f)에 들어감. #hcnt 자리는 없음
    var c = null; try { c = JSON.parse(store("tbw_cnt") || "null"); } catch (e) {}
    if (S.ready) { var s = S.docs.filter(function (d) { return d.status === "SOP" && d.grade !== "1"; }).length; c = { s: s, p: typeof S.people === "number" ? S.people : c && c.p }; store("tbw_cnt", JSON.stringify(c)); }
    // (12/3 g) 위키백과 대문 꼴: 소개 한 줄 + 'SOP 문서 N개와 최근 기여자 N명'(최근 30일 동안 쓰거나 고친 서로 다른 사람 수, 서버가 숫자만 줌)
    S.cntH = c && typeof c.s === "number" ? '<span class="hc-i">우리 모두가 만들어 가는 팀버핏 위키</span><span class="hc-n">SOP 문서 <em class="hc-v">' + c.s.toLocaleString() + "</em>개" + (typeof c.p === "number" ? '와 최근 기여자 <em class="hc-v hc-v2">' + c.p.toLocaleString() + "</em>명" : "") + "</span>" : "";
    if (el) el.innerHTML = S.cntH;
  }
  function ddFoot() { return document.body.className === "home" && S.cntH ? '<div class="dd-f">' + S.cntH + "</div>" : ""; }
  // 대문 버튼(12/3 i, 9차 추천안): 검색 상자 폭에 맞춘 한 줄. 볼트 두 개는 한 알약 안 반반(↗ = 바깥으로 나감), 글쓰기는 따로 한 칸(연필)
  var HB_OUT = '<svg class="hb-ic" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path d="M3.5 10.5l7-7M4.5 3.5h6v6"/></svg>';
  // (12/7 단 쌤) 대문 검색 상자 바로 아래 바로 가기 두 칸(로그인과 상관없이 늘 보임): 구성원 로드맵 · SOP 설명(넘겨 보는 자료라 오른쪽에 재생 표시)
  var HQ_LOGO = '<img class="hq-lg" src="tb-logo.svg" alt="" width="151" height="90">';
  var HQ_ROW = '<nav class="hq" aria-label="바로 가기"><a class="hq-b" style="--i:0" href="#/map">' + HQ_LOGO + '<span>구성원 로드맵</span></a><a class="hq-b" style="--i:1" href="./sop.html">' + HQ_LOGO + '<span>SOP 설명</span><svg class="hq-pl" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2.5 1.5v7l6-3.5z"/></svg></a></nav>';
  var HB_PEN = '<svg class="hb-pn" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2 2 0 013 3L8 19z"/><path d="M14 7l3 3"/></svg>';
  function viewHome() {
    setMode("home"); title(""); q.value = ""; dd.style.display = "none";
    // 로그인 정보를 받기 전에도 지난번 권한만큼 줄 자리를 미리 잡아 둠(나중에 끼어들며 아래가 밀리지 않게)
    var lv = S.user ? S.user.level : (!S.ready && S.t ? +(store("tbw_lv") || 0) : 0), ghost = "";   // (12/2 o) 지난번 권한(기기 기억)대로 바로 그림 → 서버 확인 뒤 다시 그려 보정
    // (12/2) 버튼 줄 = 글쓰기(로그인한 누구나) · 볼트에게 물어보기 · 버핏볼트 열기(버핏서울 계정만). 비로그인이면 줄 없음
    // (12/2 i) 대문 = 가운데 큰 검색 상자 + 그 아래 볼트 버튼(버핏서울 계정만). 분류·안내·보관함은 햄버거 안. 인기·최근은 넓은 화면 오른쪽 사이드바
    dockSearch(false);
    var hqA = Date.now() - (S.hqAt || 0) > 2000; S.hqAt = Date.now();   // (12/7) 바로 가기 떠오름은 대문에 새로 들어올 때만(로그인 확인 뒤 다시 그릴 땐 생략)
    // (12/3 n) 위계: 소개 두 줄(사이트 소개) → 검색 상자(주인공) → 낮은 단추 줄. 소개는 단추에 붙어 보이지 않게 검색 상자 위로
    main.innerHTML = '<section class="hsrch"><h1 class="sr">팀버핏 SOP 위키</h1><div id="hslot"></div>' +   // (12/7 오후 단 쌤) 대문 바로 가기 단추 줄은 뺌 → SOP 설명·작성 가이드는 햄버거 메뉴로
      (lv >= 1 ? '<div class="hbtns' + (lv >= 2 ? "" : " one") + '"' + ghost + ">" + (lv >= 2 ? '<span class="hb-v"><a class="hb-a" href="' + VOLT_ERP + '" target="_blank" rel="noopener">버핏볼트 열기' + HB_OUT + '</a><i class="hb-sep" aria-hidden="true"></i><a class="hb-a" href="' + VOLT_SLACK + '" target="_blank" rel="noopener" data-ask="1">볼트에게 물어보기' + HB_OUT + "</a></span>" : "") + '<a class="hb-w" href="#/new">' + HB_PEN + "글쓰기</a></div>" : "") + '<nav class="hq one' + (hqA ? " hq-in" : "") + '" aria-label="바로 가기"><a class="hq-b" style="--i:0" href="#/map">' + HQ_LOGO + '<span>구성원 로드맵</span></a></nav>' + "</section>";   // (12/7 밤 단 쌤) 구성원 로드맵 단추는 맨 아래, 볼트에게 물어보기 줄 밑. 로그인과 상관없이 보임   // (12/3 v) 소개 두 줄은 대문 상단바 가운데(index.html #hcnt, 단 쌤)
    dockSearch(true); drawCount();
    drawCards();
    // 문서를 보고 돌아오면 순위를 새로 받아 옴(30초에 한 번까지)
    if (S.ready && Date.now() - (S.homeAt || 0) > 30000) refreshHome();
  }
  function refreshHome() {
    return api("home").then(function (j) { S.popular = j.popular || []; S.recent = j.recent || []; S.pq = j.pq || []; S.pqAt = Date.now(); S.homeAt = Date.now(); if (typeof j.contrib === "number") S.contrib = j.contrib; if (typeof j.people === "number") S.people = j.people; drawCards(); drawCount(); }).catch(function () {});
  }
  // 첫 화면을 켜 두면 1분마다 순위를 새로 받음(창이 안 보일 때는 쉼)
  setInterval(function () { if (S.ready && document.body.className === "home" && !document.hidden) refreshHome(); }, 60000);
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 첫 화면 카드 2개: 실시간 인기 문서(지난 7일 열람 합, 어제 이 시각 대비 순위 변동) · 최근 편집된 문서. 각 5개
  var cardsKey = "";
  function drawCards() {
    var hc = $("hc"); if (!hc) return;
    if (!S.ready && !S.cached) {   // 처음 와서 기기 캐시도 없을 때만 회색 자리 표시(12/2)
      try { performance.mark("tbw-skel"); } catch (e) {}
      var ph = function (h) { return '<section class="hcard ph-card" aria-busy="true">' + h + '<ol>' + [70, 54, 62, 48, 58].map(function (w) { return '<li><i class="sk" style="width:' + w + '%"></i></li>'; }).join("") + "</ol></section>"; };
      hc.innerHTML = ph("<h2>실시간 인기 문서</h2>") + ph("<h2>최근 편집된 문서</h2>"); cardsKey = ""; return;
    }
    function pick(list) { return (list || []).map(function (x) { var d = docById(x.id); return d ? { d: d, x: x } : null; }).filter(Boolean).slice(0, 5); }
    var pop = pick(S.popular), rec = pick(S.recent);
    var key = JSON.stringify([pop.map(function (r) { return r.d.id + (r.x.isNew ? "n" : r.x.d || 0); }), rec.map(function (r) { return r.d.id + r.x.edited; })]);
    if (key === cardsKey && hc.firstChild) return;      // 바뀐 게 없으면 다시 그리지 않음(애니메이션 반복 방지)
    var again = !!cardsKey && !!hc.firstChild;          // 이미 그려진 카드를 고쳐 그림 → 들어오는 애니메이션 대신 자리 바꾸기
    cardsKey = key;
    try { if (!performance.getEntriesByName("tbw-cards").length) performance.mark("tbw-cards"); } catch (e) {}   // 첫 카드 표시 시각(속도 재기용)
    function mv(x) {
      if (x.d > 0) return '<span class="mv up" title="어제 이 시각보다 ' + x.d + '계단 올라감">▲' + x.d + "</span>";
      if (x.d < 0) return '<span class="mv dn" title="어제 이 시각보다 ' + (-x.d) + '계단 내려감">▼' + (-x.d) + "</span>";
      return "";
    }
    function li(r, i, right, norank) {
      return '<li style="--i:' + i + '" data-id="' + r.d.id + '"><a href="#/d/' + r.d.id + '">' + (norank ? "" : '<b class="n">' + (i + 1) + "</b>") + '<span class="t">' + (r.d.icon ? esc(r.d.icon) + " " : "") + esc(r.d.title || "제목 없음") + lock(r.d) + "</span>" + (right ? '<span class="w">' + right + "</span>" : "") + "</a></li>";
    }
    function card(head, rows, cls) { return '<section class="hcard' + (cls ? " " + cls : "") + '">' + head + (rows.length ? "<ol>" + rows.join("") + "</ol>" : '<p class="none">아직 기록이 없어요</p>') + "</section>"; }
    // FLIP: 다시 그리기 전 줄 위치를 재 두고, 새로 그린 뒤 그 차이만큼 되돌렸다가 제자리로 미끄러지게 함
    var before = {};
    if (again && !still) [].forEach.call(hc.querySelectorAll(".pop li[data-id]"), function (el) { before[el.getAttribute("data-id")] = el.getBoundingClientRect().top; });
    hc.innerHTML =
      card('<h2><i class="live" aria-hidden="true"></i>실시간 인기 문서 <small>(지난 7일 누적 기준)</small></h2>', pop.map(function (r, i) { return li(r, i, mv(r.x)); }), "pop") +
      card("<h2>최근 편집된 문서</h2>", rec.map(function (r, i) { return li(r, i, fmtDate(r.x.edited).slice(5).replace("-", "."), true); }));
    if (!again) return;
    hc.classList.add("upd");                            // 고쳐 그릴 때는 줄이 처음부터 보임
    if (still) return;
    [].forEach.call(hc.querySelectorAll(".pop li[data-id]"), function (el) {
      var t0 = before[el.getAttribute("data-id")], dy = t0 == null ? 0 : t0 - el.getBoundingClientRect().top;
      if (t0 == null) { el.style.opacity = "0"; } else if (dy) { el.style.transform = "translateY(" + dy + "px)"; } else return;
      el.style.transition = "none";
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        el.style.transition = "transform .6s cubic-bezier(.2,.7,.2,1), opacity .5s ease"; el.style.transform = ""; el.style.opacity = "";
      }); });
    });
  }
  // 포지션별 입구: 표의 '대상 포지션'(여러 선택). 순서는 '읽는 순서' 오름차순(빈 값은 맨 뒤) → 문서 이름순. 그림은 나중에 넣음
  var POS = ["프리랜서", "풀타임", "헤드", "총괄"];
  function posRow(cur) {
    return '<nav class="pos" aria-label="포지션별 문서"><span class="pos-l">포지션별로 읽기</span><span class="pos-b">' + POS.map(function (p) {
      return '<a href="#/p/' + encodeURIComponent(p) + '"' + (p === cur ? ' class="on" aria-current="page"' : "") + ">" + esc(p) + "</a>";
    }).join("") + "</span></nav>";
  }
  function iGa(w) { var c = String(w).charCodeAt(w.length - 1) - 44032; return c >= 0 && c < 11172 && c % 28 ? "이" : "가"; }
  // (12/3 z19 단 쌤 "한 20개 보여주고 1 | 2 | 이런 식으로 페이지가 넘어가게", "모든 문서도 포함") 목록 쪽 넘김. 한 쪽 20개
  // 목록(ol·ul)에 data-pgk="열쇠"를 달고 그린 뒤 pgScan() → 쪽 밖 줄은 숨기고 목록 아래에 번호 줄. 번호는 전체 순서 그대로(2쪽은 21부터)
  // 지금 쪽은 화면별 열쇠로 메모리에만(뒤로 가기로 돌아오면 같은 쪽, 주소는 그대로). 모든 문서는 분류 칸마다 다시 그림(PGF)
  var PG_N = 20, PG = {}, PGF = {};
  function pgNav(k, p, n, fn) {
    var nums = [], i;
    if (n <= 7) for (i = 1; i <= n; i++) nums.push(i);
    else {
      var a = Math.max(2, p - 1), b = Math.min(n - 1, p + 1); if (p <= 3) { a = 2; b = 4; } if (p >= n - 2) { a = n - 3; b = n - 1; }
      nums.push(1); if (a > 2) nums.push(0); for (i = a; i <= b; i++) nums.push(i); if (b < n - 1) nums.push(0); nums.push(n);
    }
    function arr(to, l, t) { return '<button type="button" class="pg-a" data-pgp="' + to + '" aria-label="' + l + '"' + (to < 1 || to > n ? " disabled" : "") + ">" + t + "</button>"; }
    return '<nav class="pg" aria-label="쪽 넘기기" data-pg="' + esc(k) + '"' + (fn ? ' data-pgf="1"' : "") + ">" + (n > 7 ? arr(p - 1, "이전 쪽", "‹") : "") +
      nums.map(function (x) { return x ? '<button type="button" data-pgp="' + x + '" aria-label="' + x + '쪽"' + (x === p ? ' aria-current="page"' : "") + ">" + x + "</button>" : '<span class="pg-e" aria-hidden="true">…</span>'; }).join('<i class="pg-s" aria-hidden="true"></i>') +
      (n > 7 ? arr(p + 1, "다음 쪽", "›") : "") + "</nav>";
  }
  function pgPage(k, total) { var n = Math.max(1, Math.ceil(total / PG_N)), p = Math.min(Math.max(1, PG[k] || 1), n); PG[k] = p; return { p: p, n: n, from: (p - 1) * PG_N }; }
  function pgSet(l, p, scroll) {
    var k = l.getAttribute("data-pgk"), items = [].filter.call(l.children, function (x) { return x.tagName === "LI"; }), nx = l.nextElementSibling, nav = nx && nx.classList.contains("pg") ? nx : null;
    if (p != null) PG[k] = p;
    var P = pgPage(k, items.length);
    items.forEach(function (x, i) { x.hidden = P.n > 1 && (i < P.from || i >= P.from + PG_N); });
    if (P.n <= 1) { if (nav) nav.remove(); return; }
    if (nav) nav.outerHTML = pgNav(k, P.p, P.n); else l.insertAdjacentHTML("afterend", pgNav(k, P.p, P.n));
    if (scroll) pgTop(l);
  }
  function pgScan(root) { [].forEach.call((root || main).querySelectorAll("[data-pgk]"), function (l) { pgSet(l, null, false); }); }
  function pgTop(el) {   // 그 목록 맨 위로 부드럽게(상단바 높이만큼 띄움)
    var hd = document.querySelector("header"), hh = hd ? hd.getBoundingClientRect().height : 60, y = el.getBoundingClientRect().top + window.scrollY - hh - 16;
    if (y < window.scrollY) window.scrollTo({ top: Math.max(0, y), behavior: still ? "auto" : "smooth" });
  }
  function pgReset(pre) { Object.keys(PG).forEach(function (k) { if (k.indexOf(pre) === 0) delete PG[k]; }); }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".pg [data-pgp]"); if (!b || b.disabled) return;
    var nav = b.closest(".pg"), k = nav.getAttribute("data-pg"), p = +b.getAttribute("data-pgp");
    if (nav.hasAttribute("data-pgf")) { PG[k] = p; var f = PGF[k]; if (f) { var t = f(); if (t) pgTop(t); } }
    else { var l = nav.previousElementSibling; if (l && l.getAttribute("data-pgk") === k) pgSet(l, p, true); }
    var nb = document.querySelector('.pg[data-pg="' + (window.CSS && CSS.escape ? CSS.escape(k) : k) + '"] [aria-current="page"]'); if (nb) try { nb.focus({ preventScroll: true }); } catch (x) {}
  });
  function viewPos(name) {
    setMode("page"); title(name); q.value = "";
    var list = S.docs.filter(function (d) { return (d.pos || []).indexOf(name) >= 0; }).sort(function (a, b) {
      var x = a.order == null ? Infinity : a.order, y = b.order == null ? Infinity : b.order;
      return x - y || String(a.title || "").localeCompare(String(b.title || ""), "ko");
    });
    main.innerHTML = posRow(name) + '<h1 class="rt">' + esc(name) + iGa(name) + " 먼저 읽을 문서</h1>" +
      (list.length ? '<ol class="pl" data-pgk="pos:' + esc(name) + '">' + list.map(function (d, i) {
        return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</span>" + (d.kind ? '<span class="k">' + esc(d.kind) + "</span>" : "") + "</a></li>";
      }).join("") + "</ol>" : note(S.ready ? "아직 문서가 없어요" : "불러오는 중…"));
    pgScan();
  }
  // 분류(종류)별 문서 목록. 문서 위쪽 '분류' 줄에서 들어옴
  // ── (12/2) 상단바 · 메뉴 · 최근 바뀐 문서 ─────────────────────────
  var HOME_LINE = "Expanding Your Capacity for Life";   // 대문 철학 면 대표 한 문장. 단 쌤이 고르면 여기만 바꿈
  var WIKI_GUIDE = "위키 안내";                          // 분류 밖 안내 문서. 없으면 빈 문서 규칙(권한자는 새 문서, 아니면 빈 목록)
  function guideHref() { var d = docByTitle(WIKI_GUIDE); return d ? "#/d/" + d.id : "#/guide"; }
  // (12/2 o) 위키 안내 문서가 아직 없으면 새 글 틀 대신 읽기 화면에 회색 한 줄(편집 권한자에게만 작게 '이 문서 쓰기')
  function viewGuide() {
    var d = S.ready ? docByTitle(WIKI_GUIDE) : null; if (d) { location.replace("#/d/" + d.id); return; }
    setMode("page"); q.value = ""; title(WIKI_GUIDE);
    main.innerHTML = '<article class="doc hub-only"><div class="dh"><h1>' + esc(WIKI_GUIDE) + '</h1></div><div class="body">' + grayLine(S.ready ? "위키 안내는 준비 중이에요" : "불러오는 중…") + "</div>" +
      (S.ready && canEdit() ? '<p class="hub-write"><a href="#/new/' + encodeURIComponent(WIKI_GUIDE) + '">이 문서 쓰기</a></p>' : "") + "</article>";
  }
  // (12/2 i) 상단바 = 로고 · (대문 밖) 돋보기 · 햄버거. 분류·최근·글쓰기·프로필·제보는 햄버거 패널 안으로
  var HEART_SVG = '<svg class="hrt" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
  var BM_SVG = '<svg class="bm" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/></svg>';
  var X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function navCur() {
    var p = location.hash.replace(/^#\/?/, "").split("/"), cur = "";
    if (p[0] === "k" && p[1]) { try { cur = decodeURIComponent(p[1]); } catch (e) {} }
    else if (p[0] === "p" || p[0] === "b") cur = "";   // (12/8) 조직 분류 없앰
    else if (p[0] === "d" && p[1]) { var d0 = docById(p[1]); cur = d0 && d0.kind || ""; }
    else if (p[0] === "all" || p[0] === "new" || p[0] === "archive" || p[0] === "fav" || p[0] === "my" || p[0] === "map") cur = p[0];
    else if (p[0] === "w") cur = "new";
    return { p: p, cur: cur };
  }
  function curDoc() { var p = location.hash.replace(/^#\/?/, "").split("/"); return p[0] === "d" && p[1] ? docById(p[1]) : null; }
  // (12/3 z10 단 쌤) 버핏서울 계정 = 금색 왕관, 구글 계정 = 은색 왕관. 이름 옆에 붙임
  function crown(g) { return '<svg class="crown ' + (g ? "cr-g" : "cr-s") + '" viewBox="0 0 24 24" role="img" aria-label="' + (g ? "버핏서울 계정" : "구글 계정") + '"><title>' + (g ? "버핏서울 계정" : "구글 계정") + '</title><path d="M3.5 8.5l4.6 3.9L12 5.5l3.9 6.9 4.6-3.9-1.8 8.7H5.3z"/><rect x="5.3" y="18.6" width="13.4" height="1.9" rx=".95"/></svg>'; }
  function mProf() {
    if (S.user) {
      var nm = S.user.name || S.user.email.split("@")[0], st = S.meStat;
      return '<div class="m-prof">' + av({ n: nm, p: S.user.pic }, "m-av") + '<div class="m-pi"><b><span class="nm-w">' + esc(nm) + "</span>" + crown(S.user.level >= 2) + "</b>" +
        (isStaff() ? '<a href="#/u/' + encodeURIComponent(S.user.uid || S.user.email.split("@")[0]) + '">내 프로필</a>' : '<span class="dim">' + esc(S.user.email) + "</span>") +
        (st ? '<small class="dim">만든 문서 ' + st.created + " · 고친 횟수 " + st.edits + ' · <span class="hn">' + HEART_SVG + st.helpful + "</span></small>" : "") +
        '</div><button type="button" class="m-out" data-m="out">로그아웃</button></div>';
    }
    if (S.t && !S.ready) {   // (12/3 z16 단 쌤 "로그인 확인 중이 너무 오래 뜰 때가 있어") 서버 답(차가울 때 10초 넘음)을 기다리는 동안 지난번 이름·사진·왕관을 먼저 보여 줌
      var u0 = null, lv0 = +(store("tbw_lv") || 0); try { u0 = JSON.parse(store("tbw_ui") || "null"); } catch (e) {}
      if (u0 && u0.n) return '<div class="m-prof m-chk">' + av({ n: u0.n, p: u0.pic }, "m-av") + '<div class="m-pi"><b><span class="nm-w">' + esc(u0.n) + "</span>" + (lv0 ? crown(lv0 >= 2) : "") + '</b><span class="dim">확인 중…</span></div></div>';
      return '<div class="m-prof"><span class="dim">로그인 확인 중…</span></div>';
    }
    return '<div class="m-prof"><button type="button" class="btn m-in" data-m="login">로그인</button></div>';
  }
  var MENU_T = { kind: "팀버핏 SOP", wiki: "위키" };   // (12/2 v) 메뉴 묶음 제목. 한 단어만 바꾸려면 여기
  function mt(k) { return '<h2 class="m-t" aria-hidden="true">' + esc(MENU_T[k]) + "</h2>"; }
  // (12/2 r) 햄버거 메뉴 항목 아이콘: 선 아이콘, 글자보다 어둡게(눈에 덜 띄게)
  var MI = { my: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5v4h4"/>', fav: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
    map: '<circle cx="12" cy="12" r="8.5"/><path d="M15.6 8.4l-2.3 4.9-4.9 2.3 2.3-4.9z"/><path d="M15.6 8.4l-4.9 2.3 2.6 2.6z" fill="currentColor"/>', all: '<path d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11"/>',
    rep: '<path d="M5.5 21V4.5h12l-2.5 4 2.5 4h-12"/>', sop: '<path d="M5 4.5h14v15H5z"/><path d="M10 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="none"/>', pen: '<path d="M4 20l1-4L16.5 4.5a2 2 0 013 3L8 19z"/><path d="M14 7l3 3"/>', guide: '<circle cx="12" cy="12" r="8.5"/><rect x="11.1" y="10.6" width="1.8" height="6" rx=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="7.7" r="1.15" fill="currentColor" stroke="none"/>', arch: '<path d="M3.5 5h17v4h-17z"/><path d="M5 9v10.5h14V9M10 13h4"/>' };
  function mi(k) { return '<svg class="mi" viewBox="0 0 24 24" aria-hidden="true">' + MI[k] + "</svg>"; }
  function myCnt() { var n = S.my ? S.my.draft.length : 0; return n ? '<span class="m-cnt">임시 저장 ' + n + "</span>" : ""; }
  function drawMenu() {
    S.menuPre = !!(S.t && !S.ready);   // (12/3 z16) 로그인 확인 전에 그린 메뉴면, 서버 답이 온 뒤 다시 그림(drawUser)
    var mn = $("menu"); if (!mn) return;
    if (!mn.hidden && mn.classList.contains("rep")) return;   // 제보를 쓰는 중이면 다시 그리지 않음
    var c = navCur().cur, ce = canEdit();
    function ln(h, t, on, ic) { return '<a href="' + h + '"' + (on ? ' class="on" aria-current="page"' : "") + ">" + (ic ? mi(ic) : "") + esc(t) + "</a>"; }
    mn.innerHTML = '<div class="m-top"><button type="button" class="m-x" data-m="x" aria-label="메뉴 닫기">' + X_SVG + "</button></div>" + mProf() + (canWrite() && c !== "new" ? '<div class="m-wrw"><a class="m-wr" href="#/new">글쓰기</a></div>' : "") +
      (S.user ? '<nav aria-label="내 글" class="m-fav"><a href="' + (S.my && S.my.draft.length ? "#/my/draft" : "#/my/made") + '" class="m-my' + (c === "my" ? ' on" aria-current="page' : "") + '">' + mi("my") + "내 글" + myCnt() + "</a>" + '<a href="#/fav"' + (c === "fav" ? ' class="on" aria-current="page"' : "") + ">" + mi("fav") + esc(FAV_T) + (S.fav && S.fav.length ? '<span class="m-cnt">' + S.fav.length + "</span>" : "") + "</a></nav>" : "") +
      '<nav aria-label="' + MENU_T.wiki + '">' + ln("#/map", "구성원 로드맵", c === "map", "map") + ln("./sop-guide.html", "문서 작성 가이드라인", false, "pen") + ln("#/all", "모든 문서", c === "all", "all") +
      (ce ? ln("#/archive", "보관 처리된 문서", c === "archive", "arch") : "") + ln(guideHref(), WIKI_GUIDE, false, "guide") + "</nav>" +
      '<div class="m-foot"><a href="./sop.html">팀버핏 표준운영절차 안내</a></div>';   // (12/7 오후 단 쌤) SOP 설명 → 메뉴 오른쪽 아래 작은 글자   // (12/3 w) 이름: SOP 지도 → 한눈에 보기, 보관함 → 보관 처리된 문서. 위키 안내는 맨 아래(단 쌤)
  }
  function drawRep() {
    var mn = $("menu"), d = curDoc(); mn.classList.add("rep");
    mn.innerHTML = '<div class="m-top"><button type="button" class="m-bk" data-m="back" aria-label="메뉴로 돌아가기">← 메뉴</button><button type="button" class="m-x" data-m="x" aria-label="메뉴 닫기">' + X_SVG + "</button></div>" +
      '<form class="m-rep" id="m-rep"><h2>제보</h2><label class="sr" for="m-rt">제보 내용</label><textarea id="m-rt" maxlength="1000" rows="5" placeholder="무엇이 틀렸나요? 어떤 문서가 필요한가요?" required></textarea>' +
      (d ? '<label class="m-ck"><input type="checkbox" id="m-rd" checked> 지금 보던 문서 함께 보내기<br><span class="dim">' + esc(d.title || "") + "</span></label>" : "") +
      '<button type="submit" class="btn" id="m-rs">보내기</button><p class="msg" id="m-rm" role="status"></p></form>';
    var f = $("m-rep"); f.onsubmit = function (e) {
      e.preventDefault(); var t = $("m-rt").value.trim(), m = $("m-rm"); if (!t) return;
      if (Date.now() - +(store("tbw_rp") || 0) < 60000) { m.className = "msg bad"; m.textContent = "1분 뒤에 다시 보내 주세요"; return; }
      var dev = store("tbw_dev"); if (!dev) { dev = Math.random().toString(36).slice(2) + Date.now().toString(36); store("tbw_dev", dev); }
      $("m-rs").disabled = true; m.className = "msg"; m.textContent = "보내는 중…";
      api("report", { msg: t.slice(0, 1000), doc: d && $("m-rd") && $("m-rd").checked ? d.id : "", dev: dev }).then(function () {
        store("tbw_rp", String(Date.now())); f.innerHTML = '<h2>제보</h2><p class="m-thx">보냈어요. 확인할게요.</p>';
      }).catch(function (er) { $("m-rs").disabled = false; m.className = "msg bad"; m.textContent = er.message; });
    };
    $("m-rt").focus();
  }
  function drawNav() {
    var mn = $("menu"); if (mn && mn.hidden) drawMenu();
    var p = navCur().p;
    document.documentElement.classList.remove("side");   // (12/2 w) 오른쪽 사이드바 없앰: 모든 화면 가운데 1단
  }
  var mT = null;
  function menuOpen(on) {
    var m = $("menu"); if (!m) return;
    clearTimeout(mT); m.classList.remove("m-out");
    // (12/3 z8 단 쌤) 닫을 때도 오른쪽으로 미끄러져 나감(0.2초 뒤 숨김). 움직임 줄이기 설정이면 바로 숨김
    if (!on && !m.hidden && !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) { m.classList.add("m-out"); document.documentElement.classList.remove("mopen"); $("mbtn").setAttribute("aria-expanded", "false"); mT = setTimeout(function () { m.hidden = true; m.classList.remove("m-out"); }, 200); return; }
    if (on) { m.classList.remove("rep"); m.hidden = true; drawMenu(); }
    m.hidden = !on; document.documentElement.classList.toggle("mopen", on); $("mbtn").setAttribute("aria-expanded", on ? "true" : "false");
    if (on) { srOpen(false); var x = m.querySelector(".m-x"); if (x) x.focus();
      if (S.user) loadMy().then(function () { var a0 = m.querySelector(".m-my"); if (a0 && !m.hidden) a0.innerHTML = mi("my") + "내 글" + myCnt(); a0.href = S.my && S.my.draft.length ? "#/my/draft" : "#/my/made"; });
      if (S.user && isStaff() && !S.meStat) api("profile", { u: "me" }).then(function (P) { S.meStat = P.stats; if (!m.hidden && !m.classList.contains("rep")) { var pr = m.querySelector(".m-prof"); if (pr) pr.outerHTML = mProf(); } }).catch(function () {}); }
    else m.classList.remove("rep");
  }
  function srOpen(on) { if (on && document.body.className === "home") { q.focus(); return; } document.documentElement.classList.toggle("sopen", on); $("sbtn").setAttribute("aria-expanded", on ? "true" : "false"); if (on) { menuOpen(false); q.focus(); } else dd.style.display = "none"; }
  // 대문: 검색 상자를 본문 가운데로 옮겨 씀(같은 상자라 제안·최근 검색어 그대로). 다른 화면으로 가면 상단바로 되돌림
  function dockSearch(home) { var sb = document.querySelector(".sb"), slot = $("hslot"); if (!sb) return; if (home && slot) { if (sb.parentNode !== slot) slot.appendChild(sb); } else if (sb.parentNode !== $("sbtn").parentNode) $("sbtn").parentNode.insertBefore(sb, $("sbtn")); }
  function logout() { S.t = ""; store("tbw_t", null); dropUserHome(); S.docCache = {}; S.meStat = null; S.fav = null; S.favFor = ""; panel.hidden = true; loadList().then(route); }
  $("mbtn").addEventListener("click", function () { menuOpen($("menu").hidden); });
  // (12/2 r) 제보: 햄버거에서 하단 줄로 옮김. 누르면 패널을 열고 바로 제보 칸(← 메뉴로 돌아갈 수 있음)
  if ($("ft-rep")) $("ft-rep").addEventListener("click", function (e) { e.stopPropagation(); menuOpen(true); drawRep(); var t = $("m-rt"); if (t) t.focus(); });
  $("sbtn").addEventListener("click", function () { srOpen(!document.documentElement.classList.contains("sopen")); });
  $("menu").addEventListener("click", function (e) {
    var b = e.target.closest("[data-m]"), k = b && b.getAttribute("data-m");
    if (b) e.stopPropagation();   // 패널 안을 다시 그리면 누른 단추가 문서에서 빠져 '바깥 누르기'로 오인됨
    if (k === "x") { menuOpen(false); $("mbtn").focus(); }
    else if (k === "rep") drawRep();
    else if (k === "back") { $("menu").classList.remove("rep"); drawMenu(); }
    else if (k === "out") { menuOpen(false); logout(); }
    else if (k === "login") { menuOpen(false); setTimeout(function () { if (panel.hidden) openPanel(); }, 0); }
    else if (e.target.closest("a")) menuOpen(false);
  });
  document.addEventListener("click", function (e) {
    if (!$("menu").hidden && !e.target.closest("#menu, #mbtn")) menuOpen(false);
    if (document.documentElement.classList.contains("sopen") && !e.target.closest(".sb, #sbtn")) srOpen(false);
  });
  document.addEventListener("keydown", function (e) { if (e.key !== "Escape") return; if (!$("menu").hidden) { menuOpen(false); $("mbtn").focus(); } else if (document.documentElement.classList.contains("sopen")) { srOpen(false); $("sbtn").focus(); } });
  // (12/3 z11 단 쌤 "나무위키 분류 페이지로 가자") 모든 문서 = 나무위키 분류 문서 모양.
  // 분류마다 '"운영" 분류에 속하는 문서' + 전체 N개 문서 + 첫 글자(숫자 → 영문 → ㄱ~ㅎ) 묶음을 여러 단으로. 분류 칩·찾기는 위에, 포지션·상태·등급은 '더 좁히기' 안에
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ", CHO1 = { "ㄲ": "ㄱ", "ㄸ": "ㄷ", "ㅃ": "ㅂ", "ㅆ": "ㅅ", "ㅉ": "ㅈ" };
  function firstKey(t) {
    var s = String(t || "").replace(/^[\s\[\](){}"'「『<]+/, ""), c = s.charAt(0), n = s.charCodeAt(0);
    if (!c) return { k: "기타", o: 3 };
    if (n >= 0xAC00 && n <= 0xD7A3) { var j = CHO.charAt(Math.floor((n - 0xAC00) / 588)); return { k: CHO1[j] || j, o: 2 }; }
    if (/[ㄱ-ㅎ]/.test(c)) return { k: CHO1[c] || c, o: 2 };
    if (/[0-9]/.test(c)) return { k: c, o: 0 };
    if (/[a-z]/i.test(c)) return { k: c.toUpperCase(), o: 1 };
    return { k: "기타", o: 3 };
  }
  function viewAll() {
    setMode("page"); title("모든 문서"); q.value = "";
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    var F = { q: "", k: "", pos: "", st: "", g: "" }; store("tbw_allf", null);   // 옛 기기 기억(12/7 이전) 지움
    try { var sv = S.back ? JSON.parse(sessionStorage.getItem("tbw_allf") || "null") : null; if (sv) Object.keys(F).forEach(function (k) { if (sv[k] != null && k !== "q") F[k] = sv[k]; }); else sessionStorage.removeItem("tbw_allf"); } catch (e) {}
    var all = S.docs.filter(function (d) { return d.status !== "보관됨"; });
    var kinds = KINDS.filter(function (k) { return all.some(function (d) { return d.kind === k; }); });
    var poss = []; all.forEach(function (d) { (d.pos || []).forEach(function (p) { if (poss.indexOf(p) < 0) poss.push(p); }); }); poss.sort(function (a, b) { return a.localeCompare(b, "ko"); });
    var hasDraft = all.some(function (d) { return d.status !== "SOP"; }), staff = isStaff();
    if (F.k && F.k !== "-" && kinds.indexOf(F.k) < 0) F.k = ""; if (F.pos && poss.indexOf(F.pos) < 0) F.pos = "";
    function chips(nm, list) { return '<div class="af-c" role="group">' + list.map(function (o) { return '<button type="button" data-f="' + nm + '" data-v="' + esc(o[0]) + '" aria-pressed="' + (F[nm] === o[0]) + '">' + esc(o[1]) + "</button>"; }).join("") + "</div>"; }
    function row(lab, html) { return '<div class="af-r"><span class="af-l">' + lab + "</span>" + html + "</div>"; }
    var more = (poss.length ? row("포지션", '<select class="af-s" data-f="pos" aria-label="포지션"><option value="">전체</option>' + poss.map(function (p) { return '<option value="' + esc(p) + '"' + (F.pos === p ? " selected" : "") + ">" + esc(p) + "</option>"; }).join("") + "</select>") : "") +
      (hasDraft ? row("상태", chips("st", [["", "전체"], ["SOP", "SOP"], ["임시 저장", "임시 저장"]])) : "") +
      (staff ? row("등급", chips("g", [["", "전체"], ["1", "1"], ["2", "2"], ["3", "3"]])) : "");
    main.innerHTML = '<h1 class="rt">모든 문서</h1>' +
      '<div class="af" id="af"><input type="search" class="af-q" id="af-q" placeholder="문서 이름으로 찾기" aria-label="문서 이름으로 찾기">' +
      row("분류", chips("k", [["", "전체"]].concat(kinds.map(function (k) { return [k, k]; }), [["-", "미분류"]]))) +
      (more ? '<details class="af-more"' + (F.pos || F.st || F.g ? " open" : "") + '><summary>더 좁히기<span class="af-on" id="af-on"></span></summary><div class="af-mb">' + more + "</div></details>" : "") +
      '</div><div class="ns" id="atoc"></div>';
    var box = $("atoc"), af = $("af");
    function item(d) { return '<li><a href="#/d/' + d.id + '">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</a>" + (d.status !== "SOP" ? ' <span class="draft">임시 저장</span>' : "") + "</li>"; }
    function cols(l) {
      var gs = {}, ks = [];
      l.forEach(function (d) { var f = firstKey(d.title); if (!gs[f.k]) { gs[f.k] = { k: f.k, o: f.o, l: [] }; ks.push(gs[f.k]); } gs[f.k].l.push(d); });
      ks.sort(function (a, b) { return a.o - b.o || a.k.localeCompare(b.k, "ko"); });
      return '<div class="ns-c">' + ks.map(function (g) {
        g.l.sort(function (a, b) { return String(a.title || "").localeCompare(String(b.title || ""), "ko"); });
        return '<section class="ns-g"><h3>' + esc(g.k) + '</h3><ul>' + g.l.map(item).join("") + "</ul></section>";
      }).join("") + "</div>";
    }
    function draw() {
      var qq = F.q.trim().toLowerCase(), on = (F.pos ? 1 : 0) + (F.st ? 1 : 0) + (F.g ? 1 : 0), aon = $("af-on");
      if (aon) aon.textContent = on ? " · " + on + "개" : "";
      var l = all.filter(function (d) {
        if (F.k === "-" ? KINDS.indexOf(d.kind) >= 0 : F.k && d.kind !== F.k) return false;
        if (F.pos && (d.pos || []).indexOf(F.pos) < 0) return false;
        if (F.st && (F.st === "SOP" ? d.status !== "SOP" : d.status === "SOP")) return false;
        if (F.g && d.grade !== F.g) return false;
        if (qq && (String(d.title || "") + " " + String(d.alias || "") + " " + (d.pos || []).join(" ")).toLowerCase().indexOf(qq) < 0) return false;
        return true;
      });
      if (!l.length) { box.innerHTML = note("조건에 맞는 문서가 없어요"); return; }
      var gs = kinds.map(function (k) { return { k: k, l: l.filter(function (d) { return d.kind === k; }) }; });
      gs.push({ k: "", l: l.filter(function (d) { return KINDS.indexOf(d.kind) < 0; }) });
      box.innerHTML = gs.filter(function (g) { return g.l.length; }).map(function (g) {
        var pk = "all:" + (g.k || "-"), P = pgPage(pk, g.l.length), srt = g.l.slice().sort(function (a, b) { var x = firstKey(a.title), y = firstKey(b.title); return x.o - y.o || x.k.localeCompare(y.k, "ko") || String(a.title || "").localeCompare(String(b.title || ""), "ko"); });   // (z19) 쪽은 화면의 첫 글자 묶음 순서(숫자 → 영문 → ㄱ~ㅎ)대로 자름
        PGF[pk] = function () { draw(); return box.querySelector('[data-pgs="' + pk + '"]'); };
        return '<section class="ns-s" data-pgs="' + esc(pk) + '"><h2 class="ns-h">' + (g.k ? '"' + esc(g.k) + '" 분류에 속하는 문서' : "분류가 없는 문서") + '</h2><p class="ns-n">전체 ' + g.l.length + "개 문서</p>" + cols(srt.slice(P.from, P.from + PG_N)) + (P.n > 1 ? pgNav(pk, P.p, P.n, true) : "") + "</section>";
      }).join("");
    }
    function save() { try { sessionStorage.setItem("tbw_allf", JSON.stringify({ k: F.k, pos: F.pos, st: F.st, g: F.g })); } catch (e) {} }
    af.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-f]"); if (!b) return; var nm = b.getAttribute("data-f");
      F[nm] = b.getAttribute("data-v"); [].forEach.call(af.querySelectorAll('button[data-f="' + nm + '"]'), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
      pgReset("all:"); save(); draw();
    });
    af.addEventListener("change", function (e) { if (e.target.matches("select[data-f]")) { F[e.target.getAttribute("data-f")] = e.target.value; pgReset("all:"); save(); draw(); } });
    $("af-q").addEventListener("input", function () { F.q = this.value; pgReset("all:"); draw(); });
    draw();
    repsBox(box);
  }
  function repsBox(anc) {
    if (canEdit()) {   // (12/2) 제보 목록: 편집 권한자만
      var h1 = anc || main.querySelector(".pl") || main.querySelector(".rt"); h1.insertAdjacentHTML(main.querySelector(".pl") ? "afterend" : "afterend", '<details class="reps" id="reps" style="margin-top:var(--sp-5)"><summary>제보 <b>…</b>건</summary><ol></ol></details>');
      api("reports").then(function (j) {
        var bx = $("reps"); if (!bx) return; var l = j.reports || [];
        if (S.openReps) { S.openReps = false; bx.open = true; setTimeout(function () { bx.scrollIntoView({ block: "start", behavior: "smooth" }); }, 120); }   // (z13) 제보 목록을 펼쳐 열 때 씀(지금은 부르는 곳 없음)
        // (12/2) 제보마다 [확인함] → Notion '위키 수정 기록' '처리' 체크. 확인한 제보는 아래 '확인한 제보'에 접힘
        function row(r) { return '<li data-rp="' + esc(r.id || "") + '"><p>' + esc(r.msg) + '</p><span class="rp-m"><span class="dim">' + esc(fmtDate(r.t)) + (r.doc ? " · " + esc(r.doc) : "") + (r.who ? " · " + esc(r.who) : "") + "</span>" + (r.done || !r.id ? "" : '<button type="button" class="btn ghost sm" data-rpd>확인함</button>') + "</span></li>"; }
        function draw() {
          var open = l.filter(function (r) { return !r.done; }), done = l.filter(function (r) { return r.done; });
          bx.querySelector("b").textContent = open.length;
          bx.querySelector("ol").innerHTML = (open.length ? open.map(row).join("") : '<li class="dim">' + (l.length ? "새 제보가 없어요" : "아직 제보가 없어요") + "</li>") +
            (done.length ? '<li class="rp-dn"><details><summary>확인한 제보 ' + done.length + "건</summary><ol>" + done.map(row).join("") + "</ol></details></li>" : "");
        }
        draw();
        bx.onclick = function (e) {
          var b = e.target.closest("[data-rpd]"); if (!b) return; var li = b.closest("[data-rp]"), id = li.getAttribute("data-rp");
          b.disabled = true; b.textContent = "…";
          api("repdone", { id: id }).then(function () { l.forEach(function (r) { if (r.id === id) r.done = true; }); draw(); })
            .catch(function (er) { b.disabled = false; b.textContent = "확인함"; toast((er && er.message) || "표시하지 못했어요"); });
        };
      }).catch(function () { var bx = $("reps"); if (bx) bx.querySelector("b").textContent = "?"; });
    }
  }
  function viewKind(name) {
    setMode("page"); title(name); q.value = "";
    var list = S.docs.filter(function (d) { return d.kind === name; }).sort(function (a, b) {
      var x = a.order == null ? Infinity : a.order, y = b.order == null ? Infinity : b.order;
      return x - y || String(a.title || "").localeCompare(String(b.title || ""), "ko");
    });
    main.innerHTML = '<p class="crumb"><a href="#/map">구성원 로드맵</a> › ' + esc(name) + '</p><h1 class="rt">' + esc(name) + ' <span class="cnt">' + list.length + "건</span></h1>" +
      (list.length ? '<ol class="pl" data-pgk="kind:' + esc(name) + '">' + list.map(function (d, i) {
        return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</span>" + ((d.pos || []).length ? '<span class="k">' + esc(d.pos.join(", ")) + "</span>" : "") + "</a></li>";
      }).join("") + "</ol>" : note(S.ready ? "아직 문서가 없어요" : "불러오는 중…"));
    pgScan();
  }
  function viewResults(term) {
    setMode("page"); title(term); q.value = term; rqSave(term);
    var hits = search(term), shown = {};
    hits.forEach(function (d) { shown[d.id] = 1; });
    // (12/2) 결과 한 건 = 제목 · 분류·포지션 줄 · 본문 일치 부분 미리보기(검색어 굵게)
    function where(d) {
      var w = [];
      if (d.kind) w.push('<span class="r-w">분류</span> ' + esc(d.kind));
      if ((d.pos || []).length) w.push('<span class="r-w">포지션</span> ' + esc(d.pos.join(", ")));
      return w.length ? '<span class="r-m">' + w.join('<i class="r-d" aria-hidden="true"></i>') + "</span>" : "";
    }
    function item(d, h) {
      return '<a class="r" href="#/d/' + d.id + '" data-hq="' + esc(term) + '"><span class="r-t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + "</span>" + where(d) + (h ? '<span class="r-s">' + hl(h) + "</span>" : "") + "</a>";
    }
    function draw(body) {
      var byId = {}; (body || []).forEach(function (h) { if (!byId[h.id]) byId[h.id] = h; });
      var more = (body || []).filter(function (h) { return !shown[h.id] && docById(h.id); }), n = hits.length + more.length;
      main.innerHTML = '<h1 class="rt">' + esc(term) + (body ? ' <span class="cnt">' + n + "건</span>" : "") + "</h1>" +
        (hits.length ? '<div class="res">' + hits.map(function (d) { return item(d, byId[d.id]); }).join("") + "</div>" : "") +
        (more.length ? '<h2 class="rh">본문에서</h2><div class="res">' + more.map(function (h) { return item(docById(h.id), h); }).join("") + "</div>" : "") +
        (!body ? note(S.ready ? "본문에서 찾는 중…" : "불러오는 중…") : !n ? note("찾는 문서가 없어요. 다른 말로 찾아보세요." + (S.user ? "" : " 버핏서울 계정으로 로그인하면 내부 문서까지 찾아요.")) + '<p class="home-act"><a class="btn ghost" href="#/">대문으로</a></p>' + (isStaff() ? '<p class="home-act">' + askBtn("볼트에게 물어볼까요?", "btn ghost").replace("data-ask", 'data-q="' + esc(term) + '" data-ask') + "</p>" : "") + (canEdit() ? '<p class="home-act"><a class="btn ghost" href="#/new/' + encodeURIComponent(term) + '">\u2018' + esc(term) + '\u2019 문서 만들기</a></p>' : "") : "");
    }
    draw(null);
    if (!S.ready) return;
    bodySearch(term).then(function (list) { if (location.hash === "#/s/" + encodeURIComponent(term)) draw(list); })
      .catch(function () { if (location.hash === "#/s/" + encodeURIComponent(term)) draw([]); });
  }

  // ── (12/2) 검색 결과에서 연 문서: 본문 속 검색어로 스크롤하고 차분하게 강조. 다른 곳을 누르거나 Esc면 사라짐. 읽기 화면에서만
  S.hlNext = null;
  function hlFrom(a) {
    var t = a && a.getAttribute("data-hq"), m = a && /^#\/d\/([^/]+)/.exec(a.getAttribute("href") || "");
    if (t && m && norm(t).length >= 1) { S.hlNext = { id: m[1], term: t, at: Date.now() }; rqSave(t); }
  }
  document.addEventListener("click", function (e) {
    hlClear();
    var a = e.target.closest && e.target.closest("a[data-hq]"); if (a) hlFrom(a);
  }, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") hlClear(); }, true);
  function hlClear() {
    var ms = main.querySelectorAll("mark.shl"); if (!ms.length) return;
    [].forEach.call(ms, function (m) { var p = m.parentNode; if (!p) return; while (m.firstChild) p.insertBefore(m.firstChild, m); p.removeChild(m); p.normalize(); });
  }
  function hlRun(id, term) {
    var tries = 0, iv = setInterval(function () {
      var doc = main.querySelector('.doc[data-id="' + id + '"]');
      if (++tries > 60 || location.hash.indexOf("#/d/" + id) !== 0) { clearInterval(iv); return; }
      if (!doc || main.querySelector(".skel")) return;
      clearInterval(iv);
      if (doc.classList.contains("edm") || main.querySelector(".sed") || S.editing) return;   // 편집 중이면 손대지 않음
      var body = doc.querySelector(".body"); if (!body) return;
      var k = norm(term); if (!k) return;
      // 공백을 뺀 글자 한 줄과 각 글자의 (글 조각, 위치)를 함께 만들어 띄어쓰기·대소문자 무시로 첫 위치를 찾음
      var w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, { acceptNode: function (n) {
        return n.parentNode.closest(".toc, .cl, .sec-ed, .hno, button, script, style, figcaption") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
      var flat = "", map = [], n;
      while ((n = w.nextNode())) { var v = n.nodeValue; for (var i = 0; i < v.length; i++) { var c = v.charAt(i); if (/\s/.test(c)) continue; flat += c.toLowerCase().charAt(0); map.push([n, i]); } }
      var at = flat.indexOf(k); if (at < 0) return;
      var segs = [], a0 = map[at], end = map[at + k.length - 1];
      for (var j = at; j < at + k.length; j++) { var x = map[j]; var sg = segs[segs.length - 1]; if (sg && sg.n === x[0]) sg.b = x[1] + 1; else segs.push({ n: x[0], a: x[1], b: x[1] + 1 }); }
      var first = null;
      segs.forEach(function (sg) {
        try { var r = document.createRange(); r.setStart(sg.n, sg.a); r.setEnd(sg.n, sg.b); var m = document.createElement("mark"); m.className = "shl"; r.surroundContents(m); first = first || m; } catch (e2) {}
      });
      if (!first) return;
      for (var p = first.parentNode; p && p !== main; p = p.parentNode) if (p.tagName === "DETAILS") p.open = true;
      setTimeout(function () { first.scrollIntoView({ block: "center" }); }, 0);
    }, 100);
  }

  // ── 화면: 못 찾은 검색어(편집 권한만. 메뉴·링크 없이 주소 #/misses 로만) ──
  function viewMisses() {
    if (!S.ready) { setMode("page"); title(""); main.innerHTML = note("불러오는 중…"); return; }
    if (!S.user || S.user.level < 3) { viewHome(); return; }
    setMode("page"); title("못 찾은 검색어"); q.value = "";
    main.innerHTML = '<h1 class="rt">못 찾은 검색어</h1>' + note("불러오는 중…");
    api("misses").then(function (j) {
      if (location.hash !== "#/misses") return;
      var list = j.misses || [];
      main.innerHTML = '<h1 class="rt">못 찾은 검색어 <span class="cnt">최근 30일 · ' + list.length + "개</span></h1>" +
        (list.length ? '<ol class="pl ms">' + list.map(function (m, i) {
          return '<li><a href="#/s/' + encodeURIComponent(m.q) + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(m.q) + '</span><span class="k">' + m.n + "회 · " + esc(String(m.last || "").slice(4, 6) + "." + String(m.last || "").slice(6, 8)) + "</span></a></li>";
        }).join("") + "</ol>" : note("아직 기록이 없어요"));
    }).catch(function (e) { if (e.kind === "forbidden") viewHome(); else main.innerHTML = note(e.message, "bad"); });
  }

  // ── 화면: 문서 ─────────────────────────────────────────────────
  // (12/2) 같은 문서를 동시에 두 번 부르지 않음. pf = 링크에 손만 댄 미리 받기(조회수는 실제로 열 때 'hit'로)
  S.docP = {};
  // (12/2) 최근 본 문서는 기기에 남겨 두고(누구나 보는 SOP 문서만, 20개), 다음에 열 때 먼저 그린 뒤 뒤에서 새로 받아 바뀌었으면 다시 그림
  function keepLocal(id, j) {
    try {
      var x = JSON.parse(store("tbw_dcx") || "[]").filter(function (k) { return k !== id; });
      if (j.doc && j.doc.status === "SOP" && j.doc.grade !== "1" && String(j.md || "").length < 150000) { store("tbw_dc_" + id, JSON.stringify({ at: Date.now(), j: j })); x.unshift(id); }
      else store("tbw_dc_" + id, null);
      x.slice(20).forEach(function (k) { store("tbw_dc_" + k, null); }); store("tbw_dcx", JSON.stringify(x.slice(0, 20)));
    } catch (e) {}
  }
  function fetchDoc(id, fresh, pf) {
    if (!fresh && S.docCache[id]) return Promise.resolve(S.docCache[id]);
    if (!fresh && S.docP[id]) return S.docP[id];
    if (!fresh && !pf) {
      var lc = null; try { lc = JSON.parse(store("tbw_dc_" + id) || "null"); } catch (e) {}
      if (lc && lc.j && Date.now() - lc.at < 7 * 864e5) {
        var j0 = lc.j; j0._pf = 1; S.docCache[id] = j0;
        api("doc", { id: id, pf: 1 }).then(function (j) {
          S.docCache[id] = j; keepLocal(id, j);
          if ((j.base !== j0.base || j.md !== j0.md) && location.hash.indexOf(id) >= 0 && !main.querySelector(".sed") && !S.editing) { S.restore = curPos(); route(); }
        }).catch(function (e) { if (e.kind === "not_found") { delete S.docCache[id]; store("tbw_dc_" + id, null); } });
        return Promise.resolve(j0);
      }
    }
    var pr = api("doc", { id: id, fresh: fresh ? 1 : 0, pf: pf ? 1 : 0 }).then(function (j) { if (pf) j._pf = 1; S.docCache[id] = j; keepLocal(id, j); delete S.docP[id]; return j; }, function (e) { delete S.docP[id]; throw e; });
    if (!fresh) S.docP[id] = pr;
    return pr;
  }
  // 문서 링크에 마우스를 올리거나 손가락이 닿으면 미리 받아 둠(누를 때쯤엔 이미 와 있게)
  var pfT = null;
  function pfFrom(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href^="#/d/"]'); if (!a) return;
    var id = a.getAttribute("href").split("/")[2]; if (!id || S.docCache[id] || S.docP[id]) return;
    clearTimeout(pfT); pfT = setTimeout(function () { fetchDoc(id, false, true).catch(function () {}); }, e.type === "mouseover" ? 80 : 0);
  }
  document.addEventListener("mouseover", pfFrom); document.addEventListener("touchstart", pfFrom, { passive: true }); document.addEventListener("focusin", pfFrom);
  function skel() { return '<div class="skel" aria-label="불러오는 중"><i class="sk" style="width:34%"></i><i class="sk big"></i><i class="sk" style="width:92%"></i><i class="sk" style="width:86%"></i><i class="sk" style="width:64%"></i></div>'; }
  // 각주(12/2 y, 나무위키식): 문서 끝에 제목 '각주'(h2) 절이 있고 그 아래 문단이 "[숫자] "로 시작할 때만, 본문의 [숫자]를 위첨자 링크로 바꿈. 코드·인용·링크 안은 그대로
  // 이미지 크기·정렬(12/3 b): 문서 표 '이미지 표시' 칸 = 파일열쇠:크기,정렬;… (열쇠 = 이미지 주소 ? 앞 경로의 파일 id 마디, 주소가 다시 발급돼도 그대로)
  function imgStyles(html, v) {
    var m = {}; String(v || "").split(";").forEach(function (s) { var i = s.indexOf(":"); if (i > 0) m[s.slice(0, i)] = s.slice(i + 1); });
    if (!Object.keys(m).length) return html;
    var box = document.createElement("div"); box.innerHTML = html;
    [].forEach.call(box.querySelectorAll("figure img"), function (im) {
      var a = String(im.getAttribute("src") || "").split("?")[0].split("/"), z = m[a[a.length - 2]]; if (!z) return;
      var p = z.split(","), fg = im.closest("figure"); if (p[0] === "m") fg.classList.add("w-m"); else if (p[0] === "s") fg.classList.add("w-s"); else if (/^\d+$/.test(p[0]) && +p[0] < 100) { fg.classList.add("w-p"); fg.style.setProperty("--w", Math.max(20, +p[0]) + "%"); }   // (12/3 z6) 끌어서 정한 크기(%) if (p[1] === "l" && p[0] !== "l") fg.classList.add("al-l");
    });
    return box.innerHTML;
  }
  function withFootnotes(html, cap) {   // cap = 대표 이미지 캡션(본문과 따로 그려짐): 같은 각주 처리를 걸고 withFootnotes.cap에 담음. 번호 매김은 원문 순서(대표 이미지가 맨 위)
    withFootnotes.cap = null;
    if (html.indexOf("각주") < 0) return html;
    var box = document.createElement("div"); box.innerHTML = html;
    var hs = [].filter.call(box.querySelectorAll("h2, h3, h4"), function (x) { return x.textContent.trim() === "각주"; }), h = hs[hs.length - 1]; if (!h) return html;   // 화면의 제목 태그는 Notion 제목보다 한 단계 아래(##→h3)일 수 있음
    var hl = +h.tagName.slice(1), fns = {}, n0 = 0, el = h.nextElementSibling;
    while (el && !(/^H[1-6]$/.test(el.tagName) && +el.tagName.slice(1) <= hl)) {
      if (el.tagName === "P") {
        var w0 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), t0 = w0.nextNode(), m0 = t0 && /^\s*\[(\d{1,3})\]\s*/.exec(t0.nodeValue);
        if (m0 && !fns[m0[1]]) { fns[m0[1]] = el; n0++; t0.nodeValue = t0.nodeValue.slice(m0[0].length); el.id = "fn-" + m0[1]; el.className = (el.className ? el.className + " " : "") + "fn"; var b0 = document.createElement("a"); b0.className = "fnb"; b0.href = "#fn-" + m0[1]; b0.setAttribute("data-fnb", m0[1]); b0.textContent = "[" + m0[1] + "]"; t0.parentNode.insertBefore(b0, t0); t0.parentNode.insertBefore(document.createTextNode(" "), t0); }
      }
      el = el.nextElementSibling;
    }
    if (!n0) return html;
    var w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes = [], nd, seen = {};
    while ((nd = w.nextNode())) { if (h.compareDocumentPosition(nd) & Node.DOCUMENT_POSITION_PRECEDING && /\[\d{1,3}\]/.test(nd.nodeValue) && !(nd.parentNode.closest && nd.parentNode.closest("pre, code, blockquote, a, summary, .toc"))) nodes.push(nd); }
    function conv(t) {
      var parts = t.nodeValue.split(/(\[\d{1,3}\])/), fr = document.createDocumentFragment(), hit = false;
      parts.forEach(function (p) {
        var m = /^\[(\d{1,3})\]$/.exec(p);
        if (m && fns[m[1]]) { hit = true; var s = document.createElement("sup"), a = document.createElement("a"); s.className = "fnr"; a.href = "#fn-" + m[1]; a.setAttribute("data-fn", m[1]); a.setAttribute("aria-label", "각주 " + m[1]); a.textContent = "[" + m[1] + "]"; if (!seen[m[1]]) { seen[m[1]] = 1; a.id = "fnr-" + m[1]; } s.appendChild(a); fr.appendChild(s); }
        else if (p) fr.appendChild(document.createTextNode(p));
      });
      if (hit) t.parentNode.replaceChild(fr, t);
    }
    if (cap) { var cb = document.createElement("div"); cb.innerHTML = cap; var cw = document.createTreeWalker(cb, NodeFilter.SHOW_TEXT), cn, cl = []; while ((cn = cw.nextNode())) if (/\[\d{1,3}\]/.test(cn.nodeValue) && !(cn.parentNode.closest && cn.parentNode.closest("a"))) cl.push(cn); cl.forEach(conv); withFootnotes.cap = cb.innerHTML; }
    nodes.forEach(conv);
    return box.innerHTML;
  }
  function fnGo(id) {
    var el = document.getElementById(id); if (!el) return;
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
    var t = el.classList.contains("fnb") || el.tagName === "A" ? el.closest("sup") || el : el; t.classList.add("fn-hl"); setTimeout(function () { t.classList.remove("fn-hl"); }, 1600);
  }
  document.addEventListener("click", function (e) {   // 주소(#/…)가 바뀌어 화면이 다시 그려지지 않게 직접 처리
    var a = e.target.closest && e.target.closest("a[data-fn], a[data-fnb]"); if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation(); S.fwd = false;
    fnGo(a.hasAttribute("data-fn") ? "fn-" + a.getAttribute("data-fn") : "fnr-" + a.getAttribute("data-fnb"));
  }, true);
  // PC: 위첨자에 마우스를 올리면 각주 글이 말풍선으로(휴대폰은 눌러서 내려가기만).
  // 말풍선으로 마우스를 옮겨도 열려 있음(둘 다 벗어나고 250ms 뒤 닫힘), 안의 링크는 누르고 글자는 드래그로 복사, Esc·바깥 클릭·스크롤로 닫힘(글자 선택 중엔 유지), 키보드 초점으로도 열리고 Tab으로 안 링크까지 감(12/2 z3)
  var fnTip = null, fnCur = null, fnT = 0, fnDown = false;
  function fnSel() { var s = window.getSelection && window.getSelection(); return !!(fnTip && s && s.rangeCount && !s.isCollapsed && fnTip.contains(s.anchorNode)); }
  function fnHide(force) { clearTimeout(fnT); if (!fnTip || !fnTip.classList.contains("on")) return; if (!force && (fnDown || fnSel())) return; fnTip.classList.remove("on"); fnCur = null; }
  function fnLater() { clearTimeout(fnT); fnT = setTimeout(function () { fnHide(false); }, 400); }   // 시간으로 버팀(호버 범위는 숫자 글자 상자 그대로)
  function fnShow(a) {
    if (!window.matchMedia || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    clearTimeout(fnT);
    if (fnCur === a && fnTip && fnTip.classList.contains("on")) return;   // 이미 열려 있으면 다시 그리지 않음(글자 선택이 풀리지 않게)
    if (fnSel()) return;
    var el = document.getElementById("fn-" + a.getAttribute("data-fn")); if (!el) return;
    if (!fnTip) {
      fnTip = document.createElement("div"); fnTip.id = "fnpop"; fnTip.setAttribute("role", "dialog"); fnTip.setAttribute("aria-label", "각주 내용"); document.body.appendChild(fnTip);
      fnTip.addEventListener("mouseenter", function () { clearTimeout(fnT); });
      fnTip.addEventListener("mouseleave", fnLater);
      fnTip.addEventListener("mousedown", function () { fnDown = true; });
      fnTip.addEventListener("focusin", function () { clearTimeout(fnT); });
      fnTip.addEventListener("keydown", function (e) {
        var ls = [].slice.call(fnTip.querySelectorAll("a[href]"));
        if (e.key === "Escape") { e.preventDefault(); var c = fnCur; fnHide(true); if (c) c.focus(); }
        else if (e.key === "Tab" && ls.length) {
          if (e.shiftKey && document.activeElement === ls[0]) { e.preventDefault(); if (fnCur) fnCur.focus(); }
          else if (!e.shiftKey && document.activeElement === ls[ls.length - 1]) { e.preventDefault(); var c2 = fnCur; fnHide(true); if (c2) c2.focus(); }
        }
      });
      fnTip.addEventListener("click", function (e) { if (e.target.closest("a[href^='#/']")) fnHide(true); });
    }
    fnCur = a;
    var c0 = el.cloneNode(true), b = c0.querySelector(".fnb"); if (b) b.remove();
    fnTip.innerHTML = c0.innerHTML; fnTip.classList.add("on");
    var r = a.getBoundingClientRect(), w = fnTip.offsetWidth, hgt = fnTip.offsetHeight, up = r.top > hgt + 64, left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    fnTip.classList.toggle("dn", !up); fnTip.style.left = Math.round(left) + "px"; fnTip.style.top = Math.round(up ? r.top - hgt - 4 : r.bottom + 4) + "px";
  }
  function fnBusy(e) { var s = window.getSelection && window.getSelection(); return !!(e && e.buttons) || !!(s && !s.isCollapsed && s.toString().trim() && !(fnTip && s.anchorNode && fnTip.contains(s.anchorNode))); }   // 끌기·글자 선택 중에는 열지 않음
  document.addEventListener("mouseover", function (e) { var a = e.target.closest && e.target.closest("a[data-fn]"); if (a && !fnBusy(e)) fnShow(a); });
  document.addEventListener("mouseout", function (e) { if (e.target.closest && e.target.closest("a[data-fn]") && !(e.relatedTarget && fnTip && fnTip.contains(e.relatedTarget))) fnLater(); });
  document.addEventListener("focusin", function (e) { var a = e.target.closest && e.target.closest("a[data-fn]"); if (a) fnShow(a); });
  document.addEventListener("focusout", function (e) { if (e.target.closest && e.target.closest("a[data-fn]") && !(e.relatedTarget && fnTip && fnTip.contains(e.relatedTarget))) fnLater(); });
  document.addEventListener("mouseup", function () { fnDown = false; });
  document.addEventListener("keydown", function (e) {
    if (!fnTip || !fnTip.classList.contains("on")) return;
    if (e.key === "Escape" && !fnTip.contains(document.activeElement)) fnHide(true);
    else if (e.key === "Tab" && !e.shiftKey && document.activeElement === fnCur) { var l0 = fnTip.querySelector("a[href]"); if (l0) { e.preventDefault(); l0.focus(); } }   // 위첨자에서 Tab → 말풍선 안 첫 링크
  });
  document.addEventListener("mousedown", function (e) { if (fnTip && fnTip.classList.contains("on") && !fnTip.contains(e.target) && !(e.target.closest && e.target.closest("a[data-fn]"))) { fnDown = false; fnHide(true); } });
  window.addEventListener("scroll", function () { fnHide(false); }, { passive: true });
  window.addEventListener("hashchange", function () { fnHide(true); });
  function viewDoc(id, sec, X) {
    setMode("page"); q.value = ""; var known = docById(id), here = location.hash; X = X || {};
    title(known ? known.title : "");
    main.innerHTML = '<article class="doc">' + (X.crumb || "") + '<h1>' + (known ? esc(known.title) : '<i class="sk h"></i>') + "</h1>" + skel() + "</article>";
    fetchDoc(id).then(function (j) {
      if (location.hash !== here) return;
      if (j._pf) { delete j._pf; api("hit", { id: id }).catch(function () {}); }
      var d = j.doc, r = NFM.toHtml(j.md, Object.assign({ lead: true }, NOPT)); r.html = withFootnotes(r.html, r.lead && r.lead.cap); if (r.lead && withFootnotes.cap != null) r.lead.cap = withFootnotes.cap; if (d.imgv) r.html = imgStyles(r.html, d.imgv); title(d.title);
      var known2 = docById(d.id) || {}, kind = d.kind || known2.kind || "", pos = d.pos || known2.pos || [];
      // 목차: ## / ### 제목(제목 토글 포함)에서 만들고 나무위키처럼 1. / 1.1. 번호
      var toc = r.toc.filter(function (t) { return t.lv <= 3; }), cnt = [0, 0, 0, 0];
      // 12/2(#49): 뼈대(개요·목적·방법·구성) 칸 안의 제목은 한 단계 낮춰 3.1. / 3.1.1. (저장 형식은 그대로, 표시만)
      var its = toc.map(function (t) { return { lv: t.lv, t: t.html.replace(/<[^>]+>/g, ""), gb: t.gb }; }), elv = skLv(its);
      toc.forEach(function (t, i) { t.dm = elv[i] > t.lv; t.sk = its[i].sk; t.lv = elv[i]; });
      var top = Math.min.apply(null, toc.map(function (t) { return t.lv; }).concat([9]));
      toc.forEach(function (t) {
        var k = Math.min(t.lv - top, 2); cnt[k]++; for (var z = k + 1; z < cnt.length; z++) cnt[z] = 0;
        t.no = cnt.slice(0, k + 1).map(function (x) { return x || 1; }).join(".") + "."; t.k = k;
        if (/^\s*\d+(\.\d+)*[.)]?\s/.test(t.html.replace(/<[^>]+>/g, ""))) t.no = "";   // 제목에 번호를 직접 쓴 문서는 번호를 덧붙이지 않음
      });
      var cats = (kind ? ['<span>분류:</span><a href="#/k/' + encodeURIComponent(kind) + '">' + esc(KINDS.indexOf(kind) >= 0 ? "팀버핏의 " + kind : kind) + "</a>"] : []).concat(pos.length ? ['<span class="c2">포지션:</span>'] : []).concat(pos.map(function (p) { return '<a href="#/p/' + encodeURIComponent(p) + '">' + esc(p) + "</a>"; }));
      var tocHtml = toc.length >= 2 ? '<nav class="toc"><b>목차</b>' + toc.map(function (t) { return '<a class="l' + (t.k + 1) + '" data-go="' + t.id + '">' + (t.no ? '<span class="no">' + t.no + "</span> " : "") + t.html.replace(/<a [^>]*>|<\/a>/g, "") + "</a>"; }).join("") + "</nav>" : "";
      var up = !!j.canEdit;   // 대표 이미지 올리기: 편집 권한에게만(쓰기 숨김 WRITE_ON과 따로)
      var leadHtml = r.lead ? '<figure class="lead"' + (up ? ' data-up="' + d.id + '"' : "") + '><img alt="" src="' + esc(r.lead.src) + '">' + (r.lead.cap ? "<figcaption>" + r.lead.cap + "</figcaption>" : "") + (up ? upBtn(true) : "") + "</figure>"
        : up ? '<figure class="lead empty" data-up="' + d.id + '"><div class="ph">대표 이미지 넣기<span>끌어다 놓아도 돼요</span></div>' + upBtn(false) + "</figure>" : "";
      if (!r.lead && X.badge) leadHtml = '<figure class="lead' + (/\.svg$/.test(X.badge) ? " badge" : "") + '"><img alt="" src="' + X.badge + '"></figure>';
      if (leadHtml && !r.lead && !X.badge) leadHtml = leadHtml.replace('class="lead empty"', 'class="lead empty edo"');
      S.leadCap = r.lead ? String(r.lead.cap || "").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&") : "";
      var ce = canEditDoc(d); if (S.edm !== d.id) S.edm = null;   // 다른 문서로 가면 읽기 모드로
      main.innerHTML = '<article class="doc' + (ce && S.edm ? " edm" : "") + '" data-id="' + d.id + '">' + (X.crumb || "") +
        '<div class="dh"><h1>' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title) + lock(d) + "</h1>" + '<button type="button" class="fav-b" data-fav="' + d.id + '" aria-pressed="false" aria-label="즐겨찾기" title="즐겨찾기">' + BM_SVG + "</button>" + (ce ? '<button type="button" class="edm-b" data-edm="1" aria-label="편집" title="편집"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></button>' : "") +
        (ce ? '<div class="more"><button type="button" class="more-b" data-mm aria-label="더보기" aria-expanded="false">⋯</button><div class="more-m" hidden><button type="button" data-set>문서 설정</button>' + (isStaff() ? '<a href="#/h/' + d.id + '">역사</a>' : "") + '<span class="arch-slot"></span></div></div>' : "") + "</div>" +
        (ce ? '<p class="edbar">편집 중<i></i><button type="button" data-edm="0">편집 끝내기</button></p>' : "") +
        '<p class="meta">최종 수정 ' + esc(fmtDate(j.base || d.edited)) + (d.status === "보관됨" ? " · 보관됨" : "") +
        (canEditDoc(d) && d.status === "임시 저장" ?  ' <span class="draft">· 임시 저장</span>' + (isStaff() ? ' <button type="button" class="draft-up" data-pubdoc="' + d.id + '">SOP로 올리기</button>' : "") : "") +
        (isStaff() && !ce ? ' · <a class="lnk" href="#/h/' + d.id + '">역사</a>' : "") + "</p>" +
        (d.status === "보관됨" ? '<p class="arch-note">보관 처리된 문서예요. 목록과 검색에는 나오지 않아요.</p>' : "") +
        (canEditDoc(d) ? docSet(d) : "") +
        (cats.length ? '<p class="cats">' + cats.join("") + "</p>" : "") +
        (tocHtml || leadHtml ? '<div class="dtop' + (tocHtml && leadHtml && (r.lead || X.badge) ? " two" : "") + '">' + leadHtml + tocHtml + "</div>" : "") +
        '<div class="body">' + (r.html || note("아직 내용이 없어요.")) + (X.tail || "") + "</div>" + (X.tail ? "" : nextDocs(d, kind, pos, known2)) + docFoot(d, j) + "</article>";
      // 본문 제목 앞에도 같은 번호
      toc.forEach(function (t) { var el = $(t.id); if (t.dm && el && /^H\d$/.test(el.tagName)) el.classList.add("dm"); if (t.no && el && /^H\d$/.test(el.tagName)) el.insertAdjacentHTML("afterbegin", '<span class="hno">' + t.no + "</span> "); });
      if (toc.some(function (t) { return t.sk; })) main.querySelector(".doc").classList.add("skd");   // 뼈대 문서 표시(.sk는 불러오기 줄무늬라 이름을 나눔, 12/2)
      drawFav();
      // 제목·소제목 옆 링크 복사
      var h1 = main.querySelector(".doc h1"); if (h1) h1.insertAdjacentHTML("beforeend", clBtn("", "이 문서 링크 복사"));
      [].forEach.call(main.querySelectorAll(".doc .body h2[id], .doc .body h3[id], .doc .body h4[id], .doc .body details[id] > summary"), function (el) {
        var t = el.cloneNode(true); [].forEach.call(t.querySelectorAll(".hno"), function (x) { x.remove(); });
        var tx = t.textContent.replace(/\s+/g, " ").trim(); if (tx) el.insertAdjacentHTML("beforeend", clBtn(tx, "이 소제목 링크 복사"));
      });
      bindFoot(d, j); bindSet(d); markRead(d.id); pgScan();
      [].forEach.call(main.querySelectorAll(".doc .body p"), function (x) { if (isGuide(x)) x.classList.add("guide"); });
      if (S.afterSave) {
        var A = S.afterSave; S.afterSave = null; S.restore = null;
        var hs = [].filter.call(main.querySelectorAll(".doc .body h2, .doc .body h3, .doc .body h4, .doc .body h5"), function (x) { var c = x.cloneNode(true); [].forEach.call(c.querySelectorAll(".hno,.cl,.sec-ed"), function (z) { z.remove(); }); return c.textContent.replace(/\s+/g, " ").trim() === A.sec; });
        var tg = hs[0] || main.querySelector(".doc .body");
        if (tg) {
          window.scrollTo(0, Math.max(0, tg.getBoundingClientRect().top + window.scrollY - A.top));
          if (!A.quiet) tg.insertAdjacentHTML(hs[0] ? "beforeend" : "afterbegin", '<span class="saved-k" role="status">저장했어요</span>');
          tg.classList.add("just-saved"); setTimeout(function () { var k = tg.querySelector(".saved-k"); if (k) k.remove(); tg.classList.remove("just-saved"); }, 2600);
        }
      } else if (S.restore) { restorePos(S.restore); S.restore = null; } else if (sec) jumpSec(sec);
      if (canEditDoc(d)) {
        addSectionEdits(j);
        checkArchive().then(function (a) {
          var slot = main.querySelector(".arch-slot"); if (!slot || !a) return;
          if (d.status === "보관됨") slot.innerHTML = '<button type="button" data-arc="1">되살리기</button>';
          else if (a.can) slot.innerHTML = '<button type="button" data-arc="0">보관</button>';
          else slot.innerHTML = "";
          slot.onclick = function (e) {
            var b = e.target.closest("[data-arc]"); if (!b) return;
            var back = b.getAttribute("data-arc") === "1";
            closeMore(); if (back) { archiveDoc(d.id, true, b); return; }
            askBar("'" + d.title + "' 문서를 보관할까요? 목록·검색에서 빠지고 '보관 처리된 문서'에서 되살릴 수 있어요.", [{ l: "보관", v: 1, go: 1 }, { l: "그대로 두기", v: 0 }]).then(function (v) { if (v) archiveDoc(d.id, false); });
          };
        }).catch(function () {});
      }
    }).catch(function (e) {
      main.innerHTML = '<article class="doc">' + note(e.kind === "not_found" ? (S.user ? "문서를 찾을 수 없거나 볼 권한이 없어요." : "문서를 찾을 수 없어요. 로그인하면 보이는 문서일 수 있어요.") : e.message, "bad") + "</article>";
    });
  }
  // 문서 설정(편집 권한): 종류·등급·상태를 웹에서 바꿈(Notion 위키 문서 표 칸). 보관·되살리기는 따로
  var GRADES = [{ v: "1", n: "1", l: "버핏서울 계정만 보고 고침" }, { v: "2", n: "2", l: "누구나 보고, 버핏서울 계정이 고침" }, { v: "3", n: "3", l: "누구나 보고, 일반 계정도 고침" }];   // (12/2 w) 등급 버튼 안에 번호 + 설명
  
  // (z26 단 쌤 "분류에 미분류가 없어") 분류 칩 끝에 '미분류'. 값 "-"(모든 문서 거르기와 같은 값), 서버엔 빈 값으로 보냄
  function kindChips() { return KINDS.map(function (k) { return { v: k, l: k }; }).concat([{ v: "-", l: "미분류" }]); }
  function kOut(k) { return k === "-" ? "" : k || ""; }
  function docSet(d) {
    return '<form class="dset" hidden><div class="dset-r"><span class="nd-l">분류</span>' + chipRow("kind", kindChips(), d.kind || "-") + "</div>" +
      (!isStaff() ? "" : '<div class="dset-r"><span class="nd-l">등급</span>' + chipRow("grade", GRADES, d.grade || "1") + "</div>") +   // (12/2) 회사 밖 계정은 종류만
      (d.status === "보관됨" || !isStaff() ? "" : '<div class="dset-r"><span class="nd-l">상태</span>' + chipRow("status", [{ v: "임시 저장", l: "임시 저장" }, { v: "SOP", l: "SOP" }], d.status === "SOP" ? "SOP" : "임시 저장") + '<p class="dim gtip">임시 저장: 버핏서울 계정만 봐요<br>SOP: 등급대로 공개되는 표준이에요<br>보관됨: 목록·검색에서 빠져요(⋯ 메뉴의 보관)</p></div>') +
      '<p class="msg dset-m"></p><div class="acts"><button type="submit" class="btn">저장</button><button type="button" class="btn ghost" data-x>닫기</button></div></form>';
  }
  function bindSet(d) {
    var f = main.querySelector(".dset"), b = main.querySelector("[data-set]"); if (!f || !b) return;
    b.onclick = function () { closeMore(); f.hidden = !f.hidden; if (!f.hidden) f.scrollIntoView({ block: "nearest" }); };
    f.querySelector("[data-x]").onclick = function () { f.hidden = true; };
    f.onsubmit = function (e) {
      e.preventDefault();
      var v = function (nm) { var x = f.querySelector('input[name="' + nm + '"]:checked'); return x ? x.value : ""; };
      var kk = v("kind"), props = { kind: kOut(kk), grade: v("grade") || d.grade || "1", status: v("status") }, m = f.querySelector(".dset-m");
      if (!props.status) delete props.status;   // 보관 처리된 문서는 상태를 여기서 안 바꿈(되살리기 단추)
      // 화면은 바로 바꾸고(편집 모드 그대로), 서버 저장은 뒤에서. 실패하면 되돌리고 안내(12/2)
      var old = { kind: d.kind, grade: d.grade, status: d.status }, nv = { kind: kk === "-" ? "" : props.kind || d.kind, grade: props.grade, status: props.status || d.status };
      function apply(o) { var j0 = S.docCache[d.id]; [j0 && j0.doc, docById(d.id), d].forEach(function (x) { if (x) { x.kind = o.kind; x.grade = o.grade; x.status = o.status; } }); }
      function redraw() { if (location.hash.indexOf(d.id) < 0 || main.querySelector(".sed")) return; S.restore = curPos(); viewDoc(d.id); }
      apply(nv); f.hidden = true; redraw(); saveInd(1);
      queueSave(function () {
        return api("save", { id: d.id, props: props }).then(function (r) { var j0 = S.docCache[d.id]; if (j0 && r.base) j0.base = r.base; saveInd(2); })
          .catch(function (e2) { apply(old); redraw(); saveInd(0); toast("문서 설정을 저장하지 못했어요: " + e2.message); });
      });
    };
  }
  // ── 사람·도움이 됐어요(12/2) ──────────────────────────────────
  // 사진: 구글 프로필 사진(흑백), 없으면 이름 첫 글자. 버핏서울 계정이면 누르면 그 사람 프로필(#/u/이메일 앞부분)
  // (12/2 단 쌤) 사진이 없으면 이름 한 글자: 한글은 성을 뺀 이름 첫 글자('김단'→'단', '박민규'→'민'), 영문은 첫 글자 대문자. 이름도 없으면 사람 아이콘
  var USER_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
  function ini(n) {
    n = String(n || "").trim(); if (!n || n.indexOf("@") >= 0 || n === "위키 사용자") return "";
    if (/^[\uAC00-\uD7A3]{2,5}$/.test(n)) return n.charAt(1);
    return n.charAt(0).toUpperCase();
  }
  function av(p, cls) {
    if (!p) return "";
    var i = ini(p.n), ih = i ? esc(i) : USER_SVG;
    var inner = p.p ? '<img alt="" src="' + esc(p.p) + '" referrerpolicy="no-referrer" loading="lazy" onerror="var s=this.parentNode;if(s.getAttribute(\'data-i\'))s.textContent=s.getAttribute(\'data-i\');else this.remove()">' : ih;
    var a = ' class="av' + (cls ? " " + cls : "") + '" data-i="' + esc(i) + '" title="' + esc(p.n || "") + '"';
    return p.u && isStaff() ? '<a' + a + ' href="#/u/' + encodeURIComponent(p.u) + '">' + inner + "</a>" : "<span" + a + ">" + inner + "</span>";
  }
  var FAV_T = "즐겨찾기한 문서";   // (12/2 o) 목록 이름: 햄버거·#/fav 제목·사이드바·탭 제목 모두 이 말
  // ── 즐겨찾기(12/2): 로그인한 사람 누구나. 북마크 선 아이콘, 담기면 흰 채움. 수는 안 보임(개인용) ──
  function isFav(id) { return !!(S.fav && S.fav.some(function (f) { return f.id === id; })); }
  function favSync() {
    if (!S.user) { S.fav = null; S.favFor = ""; drawFav(); return; }
    if (S.favFor === S.user.email) return; S.favFor = S.user.email;
    api("fav_list").then(function (j) { S.fav = j.favs || []; drawFav(); }).catch(function () { S.favFor = ""; });
  }
  function drawFav() {
    [].forEach.call(document.querySelectorAll("[data-fav]"), function (b) { var on = isFav(b.getAttribute("data-fav")); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    var sf = $("sfav");
    if (sf) {
      var l = (S.fav || []).filter(function (f) { return f.status !== "보관됨"; }).slice(0, 5);
      sf.hidden = !l.length;
      sf.innerHTML = l.length ? '<h2><a href="#/fav">' + FAV_T + '</a></h2><ol>' + l.map(function (f, i) { return '<li><a href="#/d/' + f.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(f.title || "제목 없음") + "</span></a></li>"; }).join("") + "</ol>" : "";
    }
    var mn = $("menu"); if (mn && !mn.hidden && !mn.classList.contains("rep")) { var a = mn.querySelector('.m-fav a[href="#/fav"]'); if (a) a.innerHTML = mi("fav") + esc(FAV_T) + (S.fav && S.fav.length ? '<span class="m-cnt">' + S.fav.length + "</span>" : "");   /* (12/2 r) 첫 링크(내 글)를 덮던 것 고침 */ }
    if (location.hash === "#/fav") viewFav();
  }
  var favBusy = null;
  function favToggle(b) {
    var id = b.getAttribute("data-fav");
    if (!S.user) { toast("로그인하면 즐겨찾기할 수 있어요"); setTimeout(function () { if (panel.hidden) openPanel(); }, 0); return; }
    // (12/3 t) 누르는 즉시 담기/빼기(서버 답 1~3초 안 기다림). 서버가 다르게 답하면 맞추고, 실패하면 되돌림
    favBusy = favBusy || {}; if (favBusy[id]) return; favBusy[id] = 1;
    var prev = (S.fav || []).slice(), want = !isFav(id);
    function put(on) {
      S.fav = (S.fav || []).filter(function (f) { return f.id !== id; });
      if (on) { var old = prev.filter(function (f) { return f.id === id; })[0], d = docById(id) || {}; S.fav.unshift(old || { id: id, title: d.title || (main.querySelector(".doc h1") || {}).textContent || "", kind: d.kind || "", edited: d.edited || "", status: d.status || "", t: new Date().toISOString() }); }
      drawFav();
    }
    put(want);
    api("fav_toggle", { id: id }).then(function (r) { if (!!r.on !== want) put(!!r.on); })
      .catch(function (e) { S.fav = prev; drawFav(); toast(e.message); }).then(function () { delete favBusy[id]; });
  }
  document.addEventListener("click", function (e) { var b = e.target.closest("[data-fav]"); if (b) { e.preventDefault(); favToggle(b); } });
  function viewFav() {
    setMode("page"); title(FAV_T); q.value = "";
    if (!S.user) { main.innerHTML = '<h1 class="rt">' + FAV_T + '</h1>' + note(S.t && !S.ready ? "로그인 확인 중…" : "로그인하면 즐겨찾기할 수 있어요"); return; }
    if (!S.fav) { main.innerHTML = '<h1 class="rt">' + FAV_T + '</h1>' + note("불러오는 중…"); favSync(); return; }
    main.innerHTML = '<h1 class="rt">' + FAV_T + ' <span class="cnt">' + S.fav.length + "건</span></h1>" + (S.fav.length ? '<ol class="pl fav-l" data-pgk="fav">' + S.fav.map(function (f, i) {
      var ar = f.status === "보관됨";
      return '<li' + (ar ? ' class="ar"' : "") + '><a href="#/d/' + f.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(f.title || "제목 없음") + (ar ? ' <span class="arb">보관됨</span>' : "") + '</span><span class="k">' + esc([f.kind, f.edited ? fmtDate(f.edited) : ""].filter(Boolean).join(" · ")) + "</span></a>" +
        '<button type="button" class="fav-b on" data-fav="' + f.id + '" aria-pressed="true" aria-label="즐겨찾기에서 빼기" title="즐겨찾기에서 빼기">' + BM_SVG + "</button></li>";
    }).join("") + "</ol>" : note("문서 제목 옆 북마크를 누르면 여기에 모여요"));
    pgScan();
  }
  // (12/3 z10 단 쌤) '도움이 됐어요' 줄 오른쪽에 분류·등급. PC는 올리면, 모바일은 누르면 설명이 뜸
  var KIND_DESC = { "제품": "회원이 어느 지점에서든 똑같이 받는 것이에요. 수업·기구·혜택·유니폼.", "공간": "회원이 머무는 룸·위생·오픈과 마감을 기준대로 유지하는 일이에요.", "VM": "포스터·사인물·프로필 보드를 기준대로 걸고 달마다 점검하는 일이에요.", "CS": "회원이 남긴 말과 처음 온 회원을 정해진 절차로 응대하는 일이에요." };   // (12/8) 분류 넷
  function dMeta(d) {
    var g = GRADES.filter(function (x) { return x.v === String(d.grade || ""); })[0], ok = KINDS.indexOf(d.kind) >= 0;
    function b(lab, head, desc) { return '<button type="button" class="dm" aria-expanded="false">' + esc(lab) + '<span class="dm-tip" role="tooltip"><b>' + esc(head) + "</b>" + esc(desc) + "</span></button>"; }
    var h = (ok ? b(d.kind, "분류 · " + d.kind, KIND_DESC[d.kind] || "") : b("미분류", "분류 없음", "아직 분류가 정해지지 않은 문서예요.")) + (g ? b(g.n + "등급", g.n + "등급", g.l) : "");
    return '<span class="dmeta">' + h + "</span>";
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest(".dm") : null;
    [].forEach.call(document.querySelectorAll('.dm[aria-expanded="true"]'), function (x) { if (x !== t) x.setAttribute("aria-expanded", "false"); });
    if (t) t.setAttribute("aria-expanded", t.getAttribute("aria-expanded") === "true" ? "false" : "true");
  });
  function docFoot(d, j) {
    var so = j.social || { likes: 0, editors: [] }, liked = store("tbw_like:" + d.id) === "1";
    var h = '<footer class="dfoot"><div class="df-r"><button type="button" class="help' + (liked ? " on" : "") + '" data-like aria-pressed="' + liked + '" title="도움이 됐어요">' + HEART_SVG + '<span class="help-t">도움이 됐어요</span><b' + (so.likes ? "" : " hidden") + ">" + (so.likes || 0) + "</b></button>" + dMeta(d) + "</div>";
    var eds = so.editors || [];
    if (so.creator || eds.length) {
      h += '<div class="ppl">';
      if (so.creator) h += '<span class="pg"><span class="pl-l">만든 사람</span>' + av(so.creator) + '<span class="pn">' + esc(so.creator.n) + "</span></span>";
      if (eds.length) {
        h += '<span class="pg"><span class="pl-l">고친 사람</span><span class="stack">' + eds.slice(0, 3).map(function (p) { return av(p); }).join("") + "</span>" +
          (eds.length > 3 ? '<button type="button" class="lnk" data-more>외 ' + (eds.length - 3) + "명</button>" : eds.length > 1 ? '<button type="button" class="lnk" data-more>모두 보기</button>' : '<span class="pn">' + esc(eds[0].n) + "</span>") + "</span>";
      }
      h += '</div><div class="ppl-all" hidden>' + eds.map(function (p) { return '<div class="pr">' + av(p) + '<span class="pn">' + esc(p.n) + "</span>" + (p.t ? '<span class="dim">' + fmtDate(new Date(p.t).toISOString()) + "</span>" : "") + "</div>"; }).join("") + "</div>";
    }
    return h + "</footer>";
  }
  function bindFoot(d, j) {
    var f = main.querySelector(".dfoot"); if (!f) return;
    f.onclick = function (e) {
      if (e.target.closest("[data-more]")) { var all = f.querySelector(".ppl-all"); all.hidden = !all.hidden; return; }
      var b = e.target.closest("[data-like]"); if (!b || b.dataset.busy) return;
      var undo = store("tbw_like:" + d.id) === "1";   // 같은 기기에서 한 번만(다시 누르면 취소). 누가 눌렀는지는 안 남김
      // (12/3 t) 누르는 즉시 켜고 숫자 ±1(서버 답 1~3초 안 기다림). 서버 숫자로 맞추고, 실패하면 되돌림
      var lb = b.querySelector("b"), n0 = parseInt(lb.textContent, 10) || 0;
      function setL(on, n) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); lb.textContent = n; lb.hidden = !n; store("tbw_like:" + d.id, on ? "1" : null); }
      setL(!undo, Math.max(0, n0 + (undo ? -1 : 1))); b.dataset.busy = "1";
      if (!undo) { b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); }   // (12/2 o) 짧은 하트 팝
      api("like", { id: d.id, undo: undo }).then(function (r) {
        lb.textContent = r.likes; lb.hidden = !r.likes; if (j.social) j.social.likes = r.likes;
      }).catch(function (e2) { setL(undo, n0); toast(e2.message); }).then(function () { delete b.dataset.busy; });
    };
  }
  // 프로필(#/u/이메일 앞부분): 버핏서울 계정만. 남의 프로필은 숫자와 문서 목록만
  function viewProfile(u) {
    setMode("page"); q.value = ""; title("프로필");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    if (!isStaff()) { main.innerHTML = '<section class="prof">' + note(S.user ? "프로필은 버핏서울 계정(@butfitseoul.com)으로 로그인하면 볼 수 있어요." : "프로필은 로그인한 뒤에 볼 수 있어요.") + (S.user ? "" : '<p><button type="button" class="btn" id="p-login">로그인</button></p>') + "</section>"; var pl = $("p-login"); if (pl) pl.onclick = function (e) { e.stopPropagation(); openPanel(); }; return; }
    main.innerHTML = note("불러오는 중…");
    api("profile", { u: u }).then(function (P) {
      if (location.hash.indexOf("#/u/") !== 0) return;
      title(P.name);
      var tags = [P.staff ? "버핏서울 계정" : "", P.editor ? "모든 권한 부여됨" : ""].concat(P.pos || []).filter(Boolean);
      function li(list, fn) { return list.length ? '<ol class="pl">' + list.map(fn).join("") + "</ol>" : '<p class="state">아직 없어요</p>'; }
      main.innerHTML = '<section class="prof"><div class="prof-h">' + av({ n: P.name, p: P.pic }, "big") +
        '<div class="prof-n"><h1>' + esc(P.name) + crown(!!P.staff) + "</h1>" + (tags.length ? '<p class="prof-t">' + tags.map(esc).join('<i></i>') + "</p>" : "") + (P.email ? '<p class="prof-e">' + esc(P.email) + "</p>" : "") + "</div></div>" +
        '<div class="stats"><div><b>' + P.stats.created + "</b><span>만든 문서</span></div><div><b>" + P.stats.edits + "</b><span>고친 횟수</span></div><div><b>" + P.stats.helpful + '</b><span class="hn" aria-label="도움이 됐어요" title="도움이 됐어요">' + HEART_SVG + "</span></div></div>" +
        '<h2 class="rh">만든 문서</h2>' + li(P.mine, function (x, i) { return '<li><a href="#/d/' + x.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(x.title) + '</span>' + (x.likes ? '<span class="k hn" title="도움이 됐어요">' + HEART_SVG + x.likes + "</span>" : "") + "</a></li>"; }) +
        '<h2 class="rh">최근 고친 문서</h2>' + li(P.recent, function (x, i) { return '<li><a href="#/d/' + x.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(x.title) + '</span><span class="k">' + fmtDate(new Date(x.t).toISOString()) + "</span></a></li>"; }) +
        '<p class="prof-f">웹에서 만들고 고친 것만 세요. 지우거나 보관한 문서는 목록에서 빠져요.</p></section>';
    }).catch(function (e) { main.innerHTML = note(e.kind === "not_found" ? "사람을 찾을 수 없어요" : e.message, "bad"); });
  }
  // ── 대표 이미지 올리기(편집 권한만) ───────────────────────────
  // 고른 사진을 3:4로 자르고(끌어서 위치 조정) 최대 900×1200 JPEG로 줄여 서버로 보냄 → 서버가 Notion 대표 이미지 블록을 바꿈
  function upBtn(has) { return '<label class="up-btn">' + (has ? "이미지 바꾸기" : "이미지 올리기") + '<input type="file" accept="image/*" hidden></label>'; }
  // 위키 안 안내줄(12/2): 브라우저 확인 창(confirm) 대신. btns = [{ l: 글자, v: 값, go: 주 버튼 }], 마지막 단추 = Esc
  function askBar(msg, btns) {
    return new Promise(function (res) {
      var o = $("askbar"); if (o) o.remove();
      var b = document.createElement("div"); b.id = "askbar"; b.setAttribute("role", "alertdialog"); b.setAttribute("aria-label", msg);
      b.innerHTML = "<p>" + esc(msg) + '</p><div class="ask-b">' + btns.map(function (x, i) { return '<button type="button" class="btn sm' + (x.go ? " go" : " ghost") + '" data-i="' + i + '">' + esc(x.l) + "</button>"; }).join("") + "</div>";
      document.body.appendChild(b);
      function done(v) { b.remove(); document.removeEventListener("keydown", k, true); res(v); }
      function k(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done((btns.filter(function (x) { return x.esc; })[0] || btns[btns.length - 1]).v); } }
      b.onclick = function (e) { var t = e.target.closest("[data-i]"); if (t) done(btns[+t.getAttribute("data-i")].v); };
      document.addEventListener("keydown", k, true);
      var f = b.querySelector(".go") || b.querySelector("button"); if (f) f.focus();
    });
  }
  // (12/3 z15 단 쌤 "팝업에서 액션하기 전까지는 다른 동작을 할 수 없게") 고르기 전에는 다른 동작을 못 하는 팝업.
  // 뒤 화면은 inert(누름·포커스 막힘) + 어두운 덮개, Tab은 팝업 단추 사이만 돎, Esc·바깥 누름은 무시. 주소가 바뀌면(뒤로 가기) 아무것도 고르지 않은 채 닫힘(v = undefined)
  function modal(o) {   // o = { t: 제목, m: 설명(HTML), btns: [{ l, v, go }] }
    return new Promise(function (res) {
      var old = $("mdl"); if (old) old.remove();
      var w = document.createElement("div"); w.id = "mdl";
      w.innerHTML = '<div class="mdl-d" role="dialog" aria-modal="true" aria-labelledby="mdl-t"' + (o.m ? ' aria-describedby="mdl-m"' : "") + '><h2 id="mdl-t">' + esc(o.t) + "</h2>" + (o.m ? '<p id="mdl-m">' + o.m + "</p>" : "") +
        '<div class="mdl-b">' + o.btns.map(function (x, i) { return '<button type="button" class="btn' + (x.go ? " go" : " ghost") + '" data-i="' + i + '">' + esc(x.l) + "</button>"; }).join("") + "</div></div>";
      var sibs = [].filter.call(document.body.children, function (x) { return !x.inert; });
      sibs.forEach(function (x) { x.inert = true; });
      document.body.appendChild(w); document.documentElement.classList.add("mdl-on");
      var bs = w.querySelectorAll("button");
      function k(e) {
        if (e.key === "Tab") { e.preventDefault(); var i = [].indexOf.call(bs, document.activeElement); i = (i + (e.shiftKey ? -1 : 1) + bs.length) % bs.length; bs[i].focus(); }
        else if (e.key === "Escape" || !w.contains(e.target)) e.preventDefault();
        e.stopPropagation();   // 단축키(검색 등)가 뒤 화면에서 돌지 않게. 단추의 Enter·Space 누름은 그대로 됨
      }
      function done(v) { document.removeEventListener("keydown", k, true); window.removeEventListener("hashchange", gone); sibs.forEach(function (x) { x.inert = false; }); w.remove(); document.documentElement.classList.remove("mdl-on"); res(v); }
      function gone() { done(undefined); }
      w.onclick = function (e) { var t = e.target.closest("[data-i]"); if (t) done(o.btns[+t.getAttribute("data-i")].v); };
      document.addEventListener("keydown", k, true); window.addEventListener("hashchange", gone);
      (w.querySelector(".go") || bs[0]).focus();
    });
  }
  // 새 문서 틀의 회색 안내 문구(옛 문서 본문에 남은 것): 읽기에서는 숨기고, 편집 상자에서는 자리 표시로
  var GUIDES = ["이게 무엇인지 짧게.", "가장 핵심이 되는 한마디.", "왜 하는지.", "어떻게 하는지.", "구체적으로 무엇이 있는지, 다른 문서 링크."];
  function isGuide(el) { return GUIDES.indexOf(el.textContent.replace(/\s+/g, " ").trim()) >= 0 && !el.querySelector("img,a"); }
  function phSync(ed) { [].forEach.call(ed.querySelectorAll("[data-ph]"), function (x) { x.classList.toggle("ph-on", !x.textContent.trim() && !x.querySelector("img,figure")); }); }
  function toast(msg) {
    var t = $("toast"); if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("on"); clearTimeout(toast.k); toast.k = setTimeout(function () { t.classList.remove("on"); }, 2200);
  }
  // 저장 상태 표시(12/2): 1 저장 중… / 2 저장했어요 / 0 실패(숨김). 화면 위 가운데 작은 회색 알약
  function saveInd(st) {
    var t = $("savei"); if (!t) { t = document.createElement("div"); t.id = "savei"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    clearTimeout(saveInd.k); saveInd.n = (saveInd.n || 0) + (st === 1 ? 1 : 0);
    if (st !== 1) saveInd.n = Math.max(0, saveInd.n - 1);
    if (st === 1 || saveInd.n > 0) { t.textContent = "저장 중…"; t.className = "on"; return; }
    if (st === 2) { t.textContent = "저장했어요"; t.className = "on ok"; saveInd.k = setTimeout(function () { t.className = ""; }, 1800); }
    else t.className = "";
  }
  // 저장은 하나씩 차례로(앞 저장이 끝나 새 시각을 받은 뒤 다음 저장)
  function queueSave(fn) { S.saveQ = (S.saveQ || Promise.resolve()).then(fn, fn); return S.saveQ; }
  window.addEventListener("beforeunload", function (e) { if (saveInd.n > 0) { e.preventDefault(); e.returnValue = ""; } });
  // 오래 남는 안내 한 줄(닫기 단추)
  function notice(msg) {
    var t = $("notice"); if (!t) { t = document.createElement("div"); t.id = "notice"; t.setAttribute("role", "alert"); document.body.appendChild(t); }
    t.innerHTML = "<span>" + esc(msg) + '</span><button type="button" aria-label="닫기">닫기</button>'; t.className = "on";
    t.querySelector("button").onclick = function () { t.className = ""; };
  }
  // 문서 제목 옆 ⋯ 메뉴(문서 설정·역사·보관)
  function closeMore() { var m = main.querySelector(".more-m"), b = main.querySelector("[data-mm]"); if (m) m.hidden = true; if (b) b.setAttribute("aria-expanded", "false"); }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-mm]");
    if (b) { var m = b.parentNode.querySelector(".more-m"); m.hidden = !m.hidden; b.setAttribute("aria-expanded", String(!m.hidden)); return; }
    if (!(e.target.closest && e.target.closest(".more-m"))) closeMore();
  });
  function openCrop(file, fig) {
    if (!file || !/^image\//.test(file.type)) { toast("사진 파일만 올릴 수 있어요"); return; }
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var W = im.naturalWidth, H = im.naturalHeight, ox = 0.5, oy = 0.5;   // 0~1: 자를 위치(가운데부터)
      var pane = document.createElement("div"); pane.className = "crop";
      pane.innerHTML = '<div class="crop-in"><b>대표 이미지</b>' +
        '<div class="crop-f"><img alt="" src="' + url + '"></div>' +
        '<p class="dim">사진을 끌어서 보일 부분을 맞춰 주세요</p>' +
        '<input id="crop-cap" maxlength="300" placeholder="설명(선택)">' +
        '<p class="crop-msg"></p><div class="crop-b"><button class="btn ghost" data-x>취소</button><button class="btn go" data-ok>올리기</button></div></div>';
      document.body.appendChild(pane);
      var box = pane.querySelector(".crop-f"), pic = box.querySelector("img"), cap = $("crop-cap"), msg = pane.querySelector(".crop-msg");
      cap.value = S.leadCap || "";
      function place() {
        var bw = box.clientWidth, bh = box.clientHeight, k = Math.max(bw / W, bh / H), w = W * k, h = H * k;
        pic.style.width = w + "px"; pic.style.height = h + "px";
        pic.style.left = -(w - bw) * ox + "px"; pic.style.top = -(h - bh) * oy + "px";
      }
      place(); window.addEventListener("resize", place);
      var drag = null;
      box.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, ox: ox, oy: oy }; box.setPointerCapture(e.pointerId); e.preventDefault(); });
      box.addEventListener("pointermove", function (e) {
        if (!drag) return;
        var bw = box.clientWidth, bh = box.clientHeight, k = Math.max(bw / W, bh / H), ex = W * k - bw, ey = H * k - bh;
        if (ex > 1) ox = Math.min(1, Math.max(0, drag.ox - (e.clientX - drag.x) / ex));
        if (ey > 1) oy = Math.min(1, Math.max(0, drag.oy - (e.clientY - drag.y) / ey));
        place();
      });
      box.addEventListener("pointerup", function () { drag = null; });
      function close() { window.removeEventListener("resize", place); pane.remove(); URL.revokeObjectURL(url); }
      pane.querySelector("[data-x]").onclick = close;
      pane.querySelector("[data-ok]").onclick = function () {
        var ok = this;
        var cw = Math.min(W, H * 3 / 4), ch = cw * 4 / 3, sx = (W - cw) * ox, sy = (H - ch) * oy;
        var ow = Math.round(Math.min(900, cw)), oh = Math.round(ow * 4 / 3), cv = document.createElement("canvas");
        cv.width = ow; cv.height = oh; var g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, ow, oh);
        g.drawImage(im, sx, sy, cw, ch, 0, 0, ow, oh);
        var data = cv.toDataURL("image/jpeg", 0.85), id = fig.getAttribute("data-up"), c = cap.value.trim();
        ok.disabled = true; ok.textContent = "올리는 중…"; msg.textContent = "";
        api("lead", { id: id, data: data.split(",")[1], cap: c }).then(function () {
          delete S.docCache[id]; S.leadCap = c; close();
          fig.classList.remove("empty", "broken");
          fig.innerHTML = '<img alt="" src="' + data + '">' + (c ? "<figcaption>" + esc(c) + "</figcaption>" : "") + upBtn(true);
          var top = fig.parentNode; if (top && top.querySelector(".toc")) top.classList.add("two");
        }).catch(function (e) {
          ok.disabled = false; ok.textContent = "다시 올리기";
          msg.textContent = e.kind === "forbidden" ? "이 계정에는 편집 권한이 없어요." : e.kind === "not_found" ? "문서를 찾지 못했어요. 새로 고친 뒤 다시 해 주세요." : (e.message || "올리지 못했어요. 잠시 뒤 다시 해 주세요.");
        });
      };
    };
    im.onerror = function () { URL.revokeObjectURL(url); toast("이 사진은 열 수 없어요. 다른 사진으로 해 주세요"); };
    im.src = url;
  }
  main.addEventListener("change", function (e) {
    var inp = e.target; if (!inp.matches || !inp.matches(".up-btn input")) return;
    var fig = inp.closest("[data-up]"); if (fig && inp.files[0]) openCrop(inp.files[0], fig); inp.value = "";
  });
  main.addEventListener("dragover", function (e) { var f = e.target.closest && e.target.closest(".edm [data-up]"); if (f) { e.preventDefault(); f.classList.add("over"); } });
  main.addEventListener("dragleave", function (e) { var f = e.target.closest && e.target.closest("[data-up]"); if (f) f.classList.remove("over"); });
  main.addEventListener("drop", function (e) {
    var f = e.target.closest && e.target.closest(".edm [data-up]"); if (!f) return;
    e.preventDefault(); f.classList.remove("over"); if (e.dataTransfer.files[0]) openCrop(e.dataTransfer.files[0], f);
  });
  // (12/2 #50) 본문 이미지가 다 불러와지면 회색 자리를 풀고, 가로·세로를 기기에 기억(다음에 열 때 정확한 자리). 최근 300개만
  main.addEventListener("load", function (e) {
    var img = e.target; if (!img || img.tagName !== "IMG" || !img.closest(".body") || !img.naturalWidth) return;
    img.classList.remove("ld");
    try { var k = img.src.split("?")[0], m = JSON.parse(localStorage.getItem("tbw_ir") || "{}"); if (!m[k]) { m[k] = [img.naturalWidth, img.naturalHeight]; var ks = Object.keys(m); if (ks.length > 300) delete m[ks[0]]; localStorage.setItem("tbw_ir", JSON.stringify(m)); } } catch (x) {}
  }, true);
  // Notion 이미지 주소는 1시간이면 만료됨 → 깨지면 본문을 한 번 새로 받아 주소만 바꿔 끼움
  var imgRetry = {};
  main.addEventListener("error", function (e) {
    var img = e.target; if (!img || img.tagName !== "IMG") return;
    var m = /^#\/d\/(\w+)/.exec(location.hash), id = m && m[1], key = img.src.split("?")[0];
    if (!id || imgRetry[id + key]) { img.closest("figure") && img.closest("figure").classList.add("broken"); return; }
    imgRetry[id + key] = 1; delete S.docCache[id];
    fetchDoc(id, true).then(function (j) {
      var u = (String(j.md).match(/https:\/\/[^\s"')]+/g) || []).filter(function (x) { return x.split("?")[0] === key; })[0];
      if (u) img.src = u.replace(/&amp;/g, "&"); else img.closest("figure") && img.closest("figure").classList.add("broken");
    }).catch(function () {});
  }, true);
  // 목차를 누르면 그 자리로(접힌 토글이면 펼침)
  main.addEventListener("click", function (e) {
    var a = e.target.closest("[data-go]"); if (!a) return;
    var el = $(a.getAttribute("data-go")); if (!el) return;
    for (var p = el; p && p !== main; p = p.parentNode) if (p.tagName === "DETAILS") p.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // ── 문단 편집(12/1 밤, 나무위키식 + 보이는 그대로 쓰기) ─────────────
  // 제목 옆 [편집] → 그 제목부터 같은 급 이상 다음 제목 전까지만 편집 상자로. 저장하면 그 문단 글자만 Notion에 바꿔 넣음(update_content)
  // 손대지 않은 블록은 원문 글자를 그대로 돌려보냄(왕복 손실 0). 표·DB·이미지처럼 여기서 못 고치는 블록은 '바꿀 수 없는 상자'로 보존
  // 등급(12/2 단 쌤 확정): 1 내부만 보고 고침 / 2 누구나 보고 버핏서울 계정이 고침 / 3 누구나 보고 로그인한 누구나 고침. 서버도 같은 규칙
  function canEditDoc(d) { return !!S.user && !!d && (d.grade === "3" ? S.user.level >= 1 : S.user.level >= 2); }
  function plainOf(html) { var x = document.createElement("div"); x.innerHTML = html; return x.textContent.replace(/\s+/g, " ").trim(); }
  function draftKey(id, h) { return "tbw_draft:" + id + ":" + plainOf(NFM.inline(h.text, NOPT)); }

  // 문서 화면이 그려진 뒤: 맨 바깥 제목과 원문 문단을 짝지어 [편집] 단추를 붙임
  function addSectionEdits(j) {
    var body = main.querySelector(".doc .body"); if (!body) return;
    var sec = NFM.sections(j.md), heads = sec.heads, k = 0, added = 0;
    [].forEach.call(body.children, function (el) {
      if (!/^H[2-5]$/.test(el.tagName)) return;
      var t = el.cloneNode(true); [].forEach.call(t.querySelectorAll(".hno,.saved-k,.cl"), function (x) { x.remove(); });
      var txt = t.textContent.replace(/\s+/g, " ").trim();
      while (k < heads.length && plainOf(NFM.inline(heads[k].text, NOPT)) !== txt) k++;
      if (k >= heads.length) return;
      el.insertAdjacentHTML("beforeend", '<button type="button" class="sec-ed" data-sec="' + k + '" aria-label="이 문단 편집">편집</button>');
      k++; added++;
    });
    if (!added && String(j.md || "").trim()) body.insertAdjacentHTML("afterbegin", '<p class="whole-ed"><button type="button" class="sec-ed" data-sec="-1" aria-label="문서 전체 편집">편집</button></p>');
    body.onclick = function (e) {
      var b = e.target.closest(".sec-ed"); if (!b) return;
      var open = main.querySelector(".sed"); if (open) { toast("열린 문단을 먼저 저장하거나 취소해 주세요"); open.scrollIntoView({ block: "start" }); return; }
      go("#/e/" + j.doc.id); return;   // (12/3 z17) 문단 편집 상자 대신 글쓰기 화면으로. openSection은 지우지 않고 부르지만 않음
      openSection(j, +b.getAttribute("data-sec"), b.parentNode);
    };
  }

  function escMd(s) {
    return s.replace(/ /g, " ").replace(/([\\`*_\[\]<~$])/g, "\\$1");
  }
  // 편집 상자 HTML → Notion 마크다운(블록 하나)
  // (12/3 n) 글자색·밑줄 = Notion <span color="…" underline="true">. 겹친 span은 만들지 않음: 안쪽 모양이 바뀌면 바깥 span을 닫고 합친 span을 열었다가 다시 엶(ctx = 지금 열린 span 모양)
  function spanOpen(x) { return x.c || x.u ? "<span" + (x.c ? ' color="' + x.c + '"' : "") + (x.u ? ' underline="true"' : "") + ">" : ""; }
  function spanClose(x) { return x.c || x.u ? "</span>" : ""; }
  function serInline(node, ctx) {
    var out = "", top = !ctx; ctx = ctx || { c: "", u: false };
    [].forEach.call(node.childNodes, function (n, i, all) {
      if (n.nodeType === 3) { out += escMd(n.nodeValue); return; }
      if (n.nodeType !== 1) return;
      var tag = n.tagName, inner;
      if (tag === "BR") { if (i < all.length - 1) out += "<br>"; return; }
      if (n.classList.contains("hno") || n.classList.contains("sec-ed") || n.classList.contains("ico")) return;
      if (tag === "IMG") { out += "![" + escMd(n.alt || "") + "](" + (n.getAttribute("src") || "") + ")"; return; }
      if (tag === "A" && n.hasAttribute("data-raw") && n.textContent === n.getAttribute("data-t")) { out += n.getAttribute("data-raw"); return; }   // 손 안 댄 멘션은 원문 그대로
      if (tag === "SPAN" || tag === "U") {
        var oc = (/(?:^|\s)c-([a-z_]+)/.exec(n.className) || [])[1] || "", nc = { c: oc || ctx.c, u: tag === "U" || n.classList.contains("u-l") || ctx.u };
        var sin = serInline(n, nc);
        out += nc.c === ctx.c && nc.u === ctx.u ? sin : spanClose(ctx) + spanOpen(nc) + sin + spanClose(nc) + spanOpen(ctx);
        return;
      }
      inner = serInline(n, ctx);
      if (/^(P|DIV|LI|H\d)$/.test(tag)) { if (out && inner && !/<br>$/.test(out)) out += "<br>"; out += inner; return; }   // 줄 안에 끼어든 문단(붙여넣기·브라우저가 만든 것)
      if (!inner.replace(/<br>/g, "").trim() && tag !== "SPAN") { out += inner; return; }
      var lead = (inner.match(/^\s*/) || [""])[0], tail = (inner.match(/\s*$/) || [""])[0], core = inner.trim();
      if (tag === "B" || tag === "STRONG") out += lead + "**" + core + "**" + tail;
      else if (tag === "I" || tag === "EM") out += lead + "*" + core + "*" + tail;
      else if (tag === "S" || tag === "STRIKE" || tag === "DEL") out += lead + "~~" + core + "~~" + tail;
      else if (tag === "CODE") out += "`" + n.textContent + "`";
      else if (tag === "A") {
        var u = n.getAttribute("data-u") || n.getAttribute("href") || "", m = /^#\/d\/([0-9a-f]{32})$/.exec(u);
        if (m) { var d = docById(m[1]); u = d && /notion\.(so|com|site)/.test(d.src || "") ? d.src : "https://www.notion.so/" + m[1]; }
        out += /^(https?:|mailto:|tel:)/i.test(u) ? lead + "[" + core + "](" + u.replace(/\)/g, "%29").replace(/\s/g, "%20") + ")" + tail : inner;
      } else out += inner;
    });
    return top ? out.replace(/<span(?: [a-z]+="[^"]*")+><\/span>/g, "") : out;   // 닫았다 연 자리에 생긴 빈 span 지움
  }
  function serBlock(el, imgs, sub) {
    if (el.nodeType === 3) { var t = escMd(el.nodeValue).trim(); return t; }
    if (el.nodeType !== 1) return "";
    var tag = el.tagName, m;
    if ((m = /^H([2-6])$/.exec(tag))) { var tx = serInline(el).trim(); return tx ? "#".repeat(Math.min(+m[1] - 1, 4)) + " " + tx : ""; }
    if (tag === "UL" || tag === "OL") return serList(el, "");
    if (el.classList.contains("callout")) {
      var ico = el.getAttribute("data-icon") || ((el.querySelector(".ico") || {}).textContent) || "💡";
      var col = (/(?:^|\s)c-([a-z_]+)/.exec(el.className) || [])[1] || "gray_bg";
      var box = el.querySelector(".callout-b") || el, parts = [];
      [].forEach.call(box.childNodes, function (k) { var s = serBlock(k, imgs, sub); if (s) parts.push(s); });
      if (!parts.length) return "";
      return '<callout icon="' + ico + '" color="' + col + '">\n' + parts.join("\n\n") + "\n</callout>";   // Notion이 내보내는 모양 그대로(안쪽 들여쓰기 없음)
    }
    if (el.classList.contains("newimg")) {
      var fid = el.getAttribute("data-fid"); if (!fid) return "";
      imgs.push({ fid: fid, cap: ((el.querySelector("input") || {}).value || "").trim(), sz: (el.getAttribute("data-w") || "l") + "," + (el.getAttribute("data-al") || "c") });
      return "⟦img:" + fid + "⟧";
    }
    if (tag === "HR") return "---";
    if (tag === "BLOCKQUOTE") return "> " + serInline(el).trim();
    if (el.classList.contains("lockbox")) return "";
    if ((tag === "DIV" || tag === "P") && el.querySelector(":scope > p, :scope > div, :scope > ul, :scope > ol, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > figure, :scope > blockquote, :scope > hr")) {
      // 브라우저가 문단 안에 목록 등을 넣은 경우: 글자 묶음은 한 문단, 상자는 따로
      var parts2 = [], run = document.createElement("p");
      function flushRun() { var t = serBlock(run, imgs, sub); if (t) parts2.push(t); run = document.createElement("p"); }
      [].slice.call(el.childNodes).forEach(function (k) {
        if (k.nodeType === 1 && /^(P|DIV|UL|OL|H[2-6]|FIGURE|BLOCKQUOTE|HR)$/.test(k.tagName)) { flushRun(); var t = serBlock(k, imgs, sub); if (t) parts2.push(t); }
        else run.appendChild(k.cloneNode(true));
      });
      flushRun();
      var c0 = (/(?:^|\s)c-([a-z_]+)/.exec(el.className || "") || [])[1];
      return parts2.join(st_dgapJoin);
    }
    var s = serInline(el).replace(/^(\s|<br>)+|(\s|<br>)+$/g, "");
    var c = (/(?:^|\s)c-([a-z_]+)/.exec(el.className || "") || [])[1];
    if (s && c && tag === "P") s = '<span color="' + c + '">' + s + "</span>";
    return s.replace(/^(\d+)\./, "$1\\.").replace(/^([#>+\-])/, "\\$1");   // (12/8 단 쌤 셀레브레이션 '\1.' 오류) 번호 목록처럼 보이는 문단은 '1\.'로 막음. '\1.'로 쓰면 Notion이 역슬래시를 글자로 저장함
  }
  function serList(el, ind) {
    var ol = el.tagName === "OL", n = 0, lines = [];
    [].forEach.call(el.children, function (li) {
      if (li.tagName !== "LI") return;
      var own = li.cloneNode(true), kids = [];
      [].forEach.call(own.querySelectorAll(":scope > ul, :scope > ol"), function (x) { x.remove(); });
      [].forEach.call(li.querySelectorAll(":scope > ul, :scope > ol"), function (x) { kids.push(serList(x, ind + "  ")); });
      var t = serInline(own).replace(/^(\s|<br>)+|(\s|<br>)+$/g, "");
      if (!t && !kids.length) return;
      lines.push(ind + (ol ? (++n) + ". " : "- ") + t);
      kids.forEach(function (k) { if (k) lines.push(k); });
    });
    return lines.join("\n");
  }
  var st_dgapJoin = "\n\n";
  function sepOf(gap) { return "\n" + (gap || []).map(function (x) { return x + "\n"; }).join(""); }

  // 편집 상자 그리기: 본문 원문을 블록으로 나눠 각 블록을 화면 모양으로. 고칠 수 있는 블록은 처음 모양(스냅숏)을 기억
  function fillEditor(ed, bodyLines) {
    var C = NFM.chunks(bodyLines), html = "";
    C.forEach(function (c, i) {
      var r = c.kind === "empty" ? "<p><br></p>" : NFM.toHtml(c.raw, NOPT).html;
      if (c.kind === "lock") html += '<div class="lockbox" contenteditable="false" data-k="' + i + '">' + (r || '<p class="note">Notion에서만 보이는 블록</p>') + '<span class="lock-l">Notion에서 고치는 블록</span></div>';
      else html += r.replace(/^<(\w+)/, '<$1 data-k="' + i + '"');
    });
    ed.innerHTML = html || "<p><br></p>";
    [].forEach.call(ed.querySelectorAll("[id]"), function (x) { if (!x.closest(".lockbox")) x.removeAttribute("id"); });
    [].forEach.call(ed.querySelectorAll("p"), function (x) {   // 안내 문구 = 진짜 글이 아님 → 비우고 자리 표시(저장 때 빠짐)
      if (x.closest(".lockbox") || !isGuide(x)) return;
      var t = x.textContent.trim(), own = x.closest("[data-k]"); if (own) own.removeAttribute("data-k");
      x.innerHTML = "<br>"; x.removeAttribute("class"); x.setAttribute("data-ph", t);
    });
    if (ed.children.length === 1 && !ed.textContent.trim() && !ed.querySelector("img,.lockbox")) ed.firstElementChild.setAttribute("data-ph", "여기에 쓰세요");
    phSync(ed);
    [].forEach.call(ed.querySelectorAll(".callout .ico"), function (x) { x.setAttribute("contenteditable", "false"); });
    [].forEach.call(ed.querySelectorAll(".lockbox a, .lockbox details"), function (x) { x.setAttribute("tabindex", "-1"); });
    var snap = {};
    [].forEach.call(ed.children, function (el) { var k = el.getAttribute("data-k"); if (k != null) snap[k] = el.outerHTML; });
    return { C: C, snap: snap };
  }
  function serializeEditor(ed, st, imgs) {
    var out = [], used = {};
    [].forEach.call(ed.childNodes, function (el) {
      var k = el.nodeType === 1 ? el.getAttribute("data-k") : null;
      if (k != null && !used[k] && st.C[k] && (el.classList.contains("lockbox") || el.outerHTML === st.snap[k])) { used[k] = 1; out.push({ k: +k, text: st.C[k].raw }); return; }
      if (el.nodeType === 1 && el.classList.contains("lockbox")) return;     // 복사된 상자 등은 버림
      var t = serBlock(el, imgs); if (t) out.push({ text: t });
    });
    var s = "";
    out.forEach(function (o, i) {
      var prev = out[i - 1];
      var gap = o.k != null && ((i === 0) || (prev && prev.k === o.k - 1)) ? st.C[o.k].gap : st.dgap;
      s += (i === 0 ? sepOf(gap) : sepOf(gap)) + o.text;
    });
    return s;
  }
  function headLine(h, raw, title) {
    if (title === plainOf(NFM.inline(h.text, NOPT))) return raw;                 // 제목 그대로면 원문 그대로(색·서식 보존)
    var t = escMd(title.trim());
    if (h.form === "md") return raw.replace(/^(#{1,4}\s+).*$/, "$1" + t);
    var lines = raw.split("\n");
    if (h.form === "tag1") return lines[0].replace(/^(<h[1-4][^>]*>).*(<\/h[1-4]>)\s*$/, "$1" + t + "$2");
    return [lines[0].replace(/^(<h[1-4][^>]*>).*$/, "$1")].concat([t], [lines[lines.length - 1]]).join("\n");
  }

  function openSection(j, k, hEl) {
    var d = j.doc, sec = NFM.sections(j.md), h = sec.heads[k], whole = k === -1;
    if (whole) { var e0 = sec.lines.length; while (e0 > 0 && sec.lines[e0 - 1].trim() === "") e0--; h = { lv: 9, a: 0, b: 0, end: e0, text: "", whole: true }; }   // 제목 없는 문서: 문서 전체가 한 문단
    if (!h) return;
    var L = sec.lines, rawHead = L.slice(h.a, h.b).join("\n"), old = L.slice(h.a, h.end).join("\n"), body = L.slice(h.b, h.end);
    if (j.md.indexOf(old) !== j.md.lastIndexOf(old)) { toast("같은 내용의 문단이 둘이라 여기서는 고칠 수 없어요"); return; }
    // 화면에서 이 문단에 해당하는 요소들(제목 ~ 같은 급 이상 다음 제목 전)을 숨기고 그 자리에 편집 상자
    var lvTag = whole ? 2 : +hEl.tagName.slice(1), hide = [hEl];
    for (var n = hEl.nextElementSibling; n && (whole || !(/^H[2-6]$/.test(n.tagName) && +n.tagName.slice(1) <= lvTag)); n = n.nextElementSibling) hide.push(n);
    var box = document.createElement("section"); box.className = "sed";
    var subTag = "h" + Math.min(lvTag + 1, 5), key = draftKey(d.id, h), title0 = plainOf(NFM.inline(h.text, NOPT));
    box.innerHTML =
      '<input class="sed-t" aria-label="문단 제목" maxlength="200" value="' + esc(title0) + '">' +
      edBar(true) +
      '<div class="sed-draft" hidden></div>' +
      '<div class="sed-b body" contenteditable="true" spellcheck="false" aria-label="문단 내용"></div>' +
      '<p class="msg sed-msg" role="status"></p>' +
      '<div class="sed-act"><button type="button" class="btn go" data-act="save">저장</button><button type="button" class="btn ghost" data-act="cancel">취소</button><span class="sed-k">⌘S 저장 · Esc 취소</span></div>';
    hEl.parentNode.insertBefore(box, hEl);
    hide.forEach(function (x) { x.hidden = true; });
    setTimeout(function () { var hd = document.querySelector("header"), r0 = box.getBoundingClientRect().top, hh = hd ? hd.getBoundingClientRect().height : 60; if (r0 < hh + 8) window.scrollBy(0, r0 - hh - 12); }, 0);
    var ed = box.querySelector(".sed-b"), ti = box.querySelector(".sed-t"), msg = box.querySelector(".sed-msg"), saving = false;
    var st = fillEditor(ed, body);
    var gaps = st.C.slice(1).map(function (c) { return c.gap.length; }); st.dgap = [""];   // Notion은 줄 하나만 띄우면 같은 블록 안 줄바꿈으로 읽음 → 새로 쓴 블록 사이는 늘 빈 줄 하나
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {}
    if (whole) ti.hidden = true; else ti.setAttribute("data-lv", lvTag);
    function current(imgs) { return whole ? serializeEditor(ed, st, imgs || []).replace(/^\n/, "") : headLine(h, rawHead, ti.value.replace(/\s+/g, " ").trim() || title0) + serializeEditor(ed, st, imgs || []); }
    var base0 = current();   // 처음 모양(안내 문구를 뺀 것). 이것과 같으면 '바뀐 것 없음'
    ed.addEventListener("input", function () { phSync(ed); });
    // 임시 보관: 쓰는 동안 기기에 남겨 두고, 저장 실패·창 닫힘 뒤 다시 열면 복구 제안
    var dt = null;
    function keepDraft() { liveToc(main.querySelector(".doc"), main.querySelector(".doc .toc")); clearTimeout(dt); dt = setTimeout(function () { var now = current(); if (now !== base0) store(key, JSON.stringify({ t: ti.value, md: serializeEditor(ed, st, []), at: Date.now(), base: j.base })); else store(key, null); }, 600); }
    var dr = null; try { dr = JSON.parse(store(key) || "null"); } catch (e) {}
    if (dr && dr.md != null) {
      var when = new Date(dr.at);   // (12/3 z15) 글쓰기와 같이 막대 → 팝업
      modal({ t: "저장하지 않은 글이 있어요", m: (when.getMonth() + 1) + "/" + when.getDate() + " " + ("0" + when.getHours()).slice(-2) + ":" + ("0" + when.getMinutes()).slice(-2) + (dr.base && j.base && dr.base !== j.base ? "<br>그 뒤 다른 곳에서 바뀌었어요. 이어 쓰면 그 수정을 덮어써요." : ""), btns: [{ l: "이어 쓰기", v: 1, go: 1 }, { l: "버리기", v: 0 }] }).then(function (v) {
        if (v === undefined || !box.isConnected) return;
        if (v) { ti.value = dr.t || title0; var s2 = fillEditor(ed, dr.md.replace(/^\n/, "").split("\n")); s2.dgap = st.dgap; s2.C.forEach(function (c) { c.raw = c.raw; }); st = s2; st.fromDraft = true; }
        else store(key, null);
        ed.focus();
      });
    }
    function close() { clearTimeout(dt); box.remove(); hide.forEach(function (x) { x.hidden = false; }); liveToc(main.querySelector(".doc"), main.querySelector(".doc .toc")); document.removeEventListener("keydown", onKey, true); if (S.editing === guard) S.editing = null; }
    // 편집 중 나가기(뒤로 가기·다른 문서·새로고침·탭 닫기): 글을 곧바로 기기에 남기고 확인
    var guard = { dirty: function () { return box.isConnected && current() !== base0; }, save: function (then) { save(then); }, discard: function () { store(key, null); close(); }, flush: function () { clearTimeout(dt); if (box.isConnected && current() !== base0) store(key, JSON.stringify({ t: ti.value, md: serializeEditor(ed, st, []), at: Date.now(), base: j.base })); } };
    S.editing = guard;
    function cancel() {
      if (current() === base0) { store(key, null); close(); return; }
      if ($("askbar")) return;
      askBar("저장 안 한 내용이 있어요", [{ l: "저장", v: "s", go: 1 }, { l: "버리기", v: "d" }, { l: "계속 쓰기", v: "c" }]).then(function (v) {
        if (v === "s") save(); else if (v === "d") { store(key, null); close(); } else ed.focus();
      });
    }
    function say(t, bad) { msg.className = "msg sed-msg" + (bad ? " bad" : ""); msg.innerHTML = t; }
    function save(then) {
      if (saving) return;
      if (up.n) { say("이미지를 올리는 중이에요. 잠시 뒤 저장해 주세요."); return; }
      var imgs = [], now = current(imgs);
      if (now === base0) { store(key, null); close(); if (then) then(); return; }
      saving = true; store(key, JSON.stringify({ t: ti.value, md: serializeEditor(ed, st, []), at: Date.now(), base: j.base }));
      var secN = whole ? "" : (ti.value.replace(/\s+/g, " ").trim() || title0);
      if (!then && !imgs.length && j.md.indexOf(old) >= 0 && j.md.indexOf(old) === j.md.lastIndexOf(old)) {
        // (12/2) 낙관적 저장: 바로 새 글로 그리고 편집 모드 유지, 위에 '저장 중…' → '저장했어요'. 실패하면 원래 글로 되돌리고 안내(쓴 글은 기기에 남음)
        var j1 = Object.assign({}, j, { md: j.md.replace(old, function () { return now; }) });
        S.docCache[d.id] = j1; S.afterSave = { sec: secN, top: box.getBoundingClientRect().top, quiet: true };
        close(); viewDoc(d.id); saveInd(1);
        queueSave(function () {
          return api("save", { id: d.id, base: j1.base, updates: [{ old_str: old, new_str: now }], imgs: [], sec: secN }).then(function (r) {
            store(key, null); if (r.base) j1.base = r.base; saveInd(2);
          }).catch(function (e) {
            saveInd(0); if (S.docCache[d.id] === j1) { if (e.kind === "conflict") delete S.docCache[d.id]; else S.docCache[d.id] = j; }
            if (location.hash.indexOf(d.id) >= 0 && !main.querySelector(".sed")) { S.restore = curPos(); viewDoc(d.id); }
            notice((e.kind === "conflict" ? "다른 곳에서 바뀌어 저장하지 못했어요." : "저장하지 못했어요: " + e.message) + " 쓰신 글은 이 기기에 남아 있어요. 그 문단 [편집]을 누르면 이어 쓸 수 있어요.");
          });
        });
        return;
      }
      say("저장하는 중…");
      api("save", { id: d.id, base: j.base, updates: [{ old_str: old, new_str: now }], imgs: imgs, sec: whole ? "" : (ti.value.replace(/\s+/g, " ").trim() || title0) }).then(function () {
        store(key, null); delete S.docCache[d.id];
        if (then) { close(); then(); return; }
        S.afterSave = { sec: whole ? "" : (ti.value.replace(/\s+/g, " ").trim() || title0), top: box.getBoundingClientRect().top };   // 저장 뒤 그 문단 자리 유지(12/2)
        return fetchDoc(d.id, true).then(function () { close(); viewDoc(d.id); });
      }).catch(function (e) {
        saving = false;
        if (e.kind === "conflict") {
          say('다른 곳에서 바뀌었어요. 새로 불러올까요? <button type="button" class="lnk" data-act="reload">새로 불러오기</button><br><span class="dim">쓰신 글은 이 기기에 남겨 두었어요. 다시 [편집]을 누르면 이어 쓸 수 있어요.</span>', true);
        } else say(esc(e.message) + '<br><span class="dim">쓰신 글은 이 기기에 남겨 두었어요.</span>', true);
      });
    }
    // 단추줄(문단 편집·새 문서 공용)
    var up = { n: 0 };
    var T = edTools(box.querySelector(".sed-bar"), box.querySelector(".sed-file"), function () { return ed; }, function () { keepDraft(); }, up, { sv: function () { save(); } });
    T.bind(ed); ti.addEventListener("input", keepDraft);
    // 단축키: 한글 조합 중에는 아무것도 가로채지 않음
    var pend = false;
    function savePending() { if (!pend) return; pend = false; save(); }
    ed.addEventListener("compositionend", function () { if (pend) setTimeout(savePending, 0); });
    ti.addEventListener("compositionend", function () { if (pend) setTimeout(savePending, 0); });
    function onKey(e) {
      if (e.isComposing || e.keyCode === 229) {   // 조합 중 ⌘S: 브라우저 '페이지 저장'은 막고, 조합이 끝난 뒤 저장(마지막 글자 포함)
        if ((e.metaKey || e.ctrlKey) && e.code === "KeyS" && box.isConnected) { e.preventDefault(); pend = true; setTimeout(savePending, 300); }
        return;
      }
      if (!box.isConnected) return;
      if (document.querySelector(".lpick") || $("askbar")) return;
      var mod = e.metaKey || e.ctrlKey;
      if (mod && (e.key === "s" || e.key === "S")) { e.preventDefault(); save(); }
      else if (e.key === "Escape") { e.preventDefault(); cancel(); }
      else if (e.target === ti && e.key === "Enter") { e.preventDefault(); ed.focus(); }
    }
    document.addEventListener("keydown", onKey, true);
    box.addEventListener("click", function (e) {
      var a = e.target.closest("[data-act]"); if (!a) return;
      var act = a.getAttribute("data-act");
      if (act === "save") save(); else if (act === "cancel") cancel();
      else if (act === "reload") { close(); delete S.docCache[d.id]; fetchDoc(d.id, true).then(function () { viewDoc(d.id); }); }
    });
    box.scrollIntoView({ block: "start" });
    ed.focus();
  }
  // ── 편집 단추줄(12/2): 문단 편집·새 문서가 같은 단추줄을 씀. 큰 제목 = ##, 작은 제목 = ###(화면에서는 h3·h4)
  // (12/2) 휴대폰 서식 줄을 키보드 위에 붙임: 키보드가 가린 높이를 --kb로
  if (window.visualViewport) { var kbF = function () { var v = window.visualViewport, h = Math.max(0, Math.round(window.innerHeight - v.height - v.offsetTop)); document.documentElement.style.setProperty("--kb", h + "px"); }; visualViewport.addEventListener("resize", kbF); visualViewport.addEventListener("scroll", kbF); }
  // (12/3 n) 편집 도구줄 = 네이버 스마트에디터 ONE 꼴. PC: 위 '넣기' 줄(아이콘 + 작은 글자) + 아래 글자 서식 줄(묶음 사이 세로선), 휴대폰: 화면 아래 가로 스크롤 한 줄
  // 단추는 Notion 마크다운으로 저장했다가 다시 불러와도 살아남는 것만: 문단·제목·굵게·기울임·밑줄·취소선·글자색(Notion 색 이름)·목록·인용·구분선·콜아웃·이미지·링크
  var ED_IC = {
    img: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 15.5l-5-5-8.5 9"/>',
    qt: '<path d="M10 7H6.5A1.5 1.5 0 005 8.5V12h5V7zM10 12c0 3-1.5 4.5-4 5M19 7h-3.5A1.5 1.5 0 0014 8.5V12h5V7zM19 12c0 3-1.5 4.5-4 5"/>',
    hr: '<path d="M3 12h18"/><path d="M7 6.5h10M7 17.5h10" stroke-opacity=".35"/>',
    co: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7.5 10h9M7.5 14h5.5"/>',
    ln: '<path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1"/>',
    ul: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20"/><circle class="f" cx="5" cy="6.5" r="1.3"/><circle class="f" cx="5" cy="12" r="1.3"/><circle class="f" cx="5" cy="17.5" r="1.3"/>',
    ol: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="M4 5l1.4-.8V9M3.6 14.3a1.3 1.3 0 012.5.4c0 1-2.6 2-2.6 3.1h2.7"/>',
    un: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
    re: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>'
  };
  var ED_COLORS = [["", "기본"], ["gray", "회색"], ["brown", "갈색"], ["orange", "주황"], ["yellow", "노랑"], ["green", "초록"], ["blue", "파랑"], ["purple", "보라"], ["pink", "분홍"], ["red", "빨강"]];   // Notion 글자색 이름 그대로
  // (12/3 n) 사진 편집 창(네이버 사진 편집의 '자르기·회전'만): 자유·3:4·4:3·1:1 자르기, 90도 돌리기. canvas로 새 파일을 만들어 돌려줌(라이브러리 없음)
  // opt = { ratio: "3:4", lock: true(비율 고정), title } → Promise(File | null=취소)
  var IE_R = { free: 0, "3:4": 3 / 4, "4:3": 4 / 3, "1:1": 1 };
  function imgEdit(file, opt) {
    opt = opt || {};
    return new Promise(function (done) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onerror = function () { URL.revokeObjectURL(url); toast("이 사진은 열 수 없어요"); done(null); };
      im.onload = function () {
        var rot = 0, ratio = opt.ratio || "free", cv = document.createElement("canvas"), cr = null, png = file.type === "image/png";
        var pane = document.createElement("div"); pane.className = "ie"; pane.setAttribute("role", "dialog"); pane.setAttribute("aria-label", opt.title || "사진 편집");
        pane.innerHTML = '<div class="ie-in"><div class="ie-h"><b>' + esc(opt.title || "사진 편집") + '</b><button type="button" class="ie-x" data-ie="x" aria-label="닫기">' + X_SVG + "</button></div>" +
          '<div class="ie-st"><div class="ie-w"><div class="ie-c"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>' +
          '<div class="ie-t">' + (opt.lock ? "" : '<span class="ie-g" role="group" aria-label="자르기 비율">' + ["free", "3:4", "4:3", "1:1"].map(function (k) { return '<button type="button" data-r="' + k + '">' + (k === "free" ? "자유" : k) + "</button>"; }).join("") + "</span>") +
          '<button type="button" class="ie-rot" data-ie="rot"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></svg>돌리기</button></div>' +
          '<div class="ie-b"><button type="button" class="btn ghost" data-ie="x">취소</button><button type="button" class="btn" data-ie="ok">완료</button></div></div>';
        document.body.appendChild(pane);
        var w8 = pane.querySelector(".ie-w"), box = pane.querySelector(".ie-c"); w8.insertBefore(cv, box);
        function draw() {   // 돌린 원본(긴 변 2000px 이하)을 바탕 canvas로
          var sc = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * sc), h = Math.round(im.naturalHeight * sc), side = rot % 180 !== 0;
          cv.width = side ? h : w; cv.height = side ? w : h; var g = cv.getContext("2d");
          if (!png) { g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); }
          g.save(); g.translate(cv.width / 2, cv.height / 2); g.rotate(rot * Math.PI / 180); g.drawImage(im, -w / 2, -h / 2, w, h); g.restore();
        }
        function fit() {   // 비율에 맞는 가장 큰 칸을 가운데에
          var W = cv.width, H = cv.height, r = IE_R[ratio];
          if (!r) { cr = { x: 0, y: 0, w: W, h: H }; return; }
          var w = Math.min(W, H * r), h = w / r; cr = { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
        }
        function show() {
          var k = cv.clientWidth / cv.width; if (!k) return;
          box.style.left = cr.x * k + "px"; box.style.top = cr.y * k + "px"; box.style.width = cr.w * k + "px"; box.style.height = cr.h * k + "px";
          [].forEach.call(pane.querySelectorAll("[data-r]"), function (b) { b.classList.toggle("on", b.getAttribute("data-r") === ratio); b.setAttribute("aria-pressed", b.getAttribute("data-r") === ratio ? "true" : "false"); });
        }
        draw(); fit(); show(); requestAnimationFrame(show); window.addEventListener("resize", show);
        var drag = null;
        box.addEventListener("pointerdown", function (e) {
          e.preventDefault(); try { box.setPointerCapture(e.pointerId); } catch (x) {}
          var h = e.target.getAttribute("data-h"), c0 = { x: cr.x, y: cr.y, w: cr.w, h: cr.h };
          drag = { h: h, sx: e.clientX, sy: e.clientY, c: c0, ax: h && h[1] === "w" ? c0.x + c0.w : c0.x, ay: h && h[0] === "n" ? c0.y + c0.h : c0.y };
        });
        box.addEventListener("pointermove", function (e) {
          if (!drag) return;
          var k = cv.clientWidth / cv.width, W = cv.width, H = cv.height, dx = (e.clientX - drag.sx) / k, dy = (e.clientY - drag.sy) / k, c = drag.c, r = IE_R[ratio], min = Math.min(60, W, H);
          if (!drag.h) { cr.x = Math.max(0, Math.min(W - c.w, c.x + dx)); cr.y = Math.max(0, Math.min(H - c.h, c.y + dy)); show(); return; }
          var left = drag.h[1] === "w", top = drag.h[0] === "n";
          var px = (left ? c.x : c.x + c.w) + dx, py = (top ? c.y : c.y + c.h) + dy;
          var maxW = left ? drag.ax : W - drag.ax, maxH = top ? drag.ay : H - drag.ay;
          var w = Math.max(min, Math.min(maxW, Math.abs(px - drag.ax))), h = Math.max(min, Math.min(maxH, Math.abs(py - drag.ay)));
          if (r) { if (w / h > r) w = h * r; else h = w / r; if (w > maxW) { w = maxW; h = w / r; } if (h > maxH) { h = maxH; w = h * r; } }
          cr = { x: left ? drag.ax - w : drag.ax, y: top ? drag.ay - h : drag.ay, w: w, h: h }; show();
        });
        box.addEventListener("pointerup", function () { drag = null; }); box.addEventListener("pointercancel", function () { drag = null; });
        function close(v) { window.removeEventListener("resize", show); document.removeEventListener("keydown", key, true); pane.remove(); URL.revokeObjectURL(url); done(v); }
        function key(e) { if (e.key === "Escape") { e.stopPropagation(); close(null); } }
        document.addEventListener("keydown", key, true);
        pane.addEventListener("click", function (e) {
          var r = e.target.closest("[data-r]"); if (r) { ratio = r.getAttribute("data-r"); fit(); show(); return; }
          var b = e.target.closest("[data-ie]"); if (!b) { if (e.target === pane) close(null); return; }
          var k = b.getAttribute("data-ie");
          if (k === "x") close(null);
          else if (k === "rot") { rot = (rot + 90) % 360; draw(); fit(); show(); requestAnimationFrame(show); }
          else if (k === "ok") {
            var out = document.createElement("canvas"); out.width = Math.max(1, Math.round(cr.w)); out.height = Math.max(1, Math.round(cr.h));
            out.getContext("2d").drawImage(cv, Math.round(cr.x), Math.round(cr.y), out.width, out.height, 0, 0, out.width, out.height);
            var mime = png ? "image/png" : "image/jpeg";
            out.toBlob(function (bl) { if (!bl) { toast("사진을 만들지 못했어요"); return; } close(new File([bl], (png ? "edit.png" : "edit.jpg"), { type: mime })); }, mime, 0.92);
          }
        });
        try { pane.querySelector('[data-ie="ok"]').focus(); } catch (e) {}
      };
      im.src = url;
    });
  }
  function edIco(k) { return '<svg class="ed-i" viewBox="0 0 24 24" aria-hidden="true">' + ED_IC[k] + "</svg>"; }
  function edBar(sv) {
    function ins(b) { return '<button type="button" class="ed-ins" data-cmd="' + b[0] + '" aria-label="' + (b[2] || b[1]) + '" title="' + (b[2] || b[1]) + '">' + edIco(b[0]) + "<span>" + b[1] + "</span></button>"; }
    function fm(b) { return '<button type="button" class="ed-f ef-' + b[0] + '" data-cmd="' + b[0] + '"' + (b[2] ? ' aria-label="' + b[2] + '" title="' + b[3] + '"' : "") + (b[4] ? ' aria-pressed="false"' : "") + ">" + b[1] + "</button>"; }
    function g(list) { return '<span class="ed-g" role="group">' + list.map(fm).join("") + "</span>"; }
    return '<div class="sed-bar ed-bar" role="toolbar" aria-label="편집 도구">' +
      '<div class="ed-r1">' + [["img", "사진"], ["qt", "인용구"], ["hr", "구분선"], ["co", "콜아웃"], ["ln", "링크", "문서 링크"]].map(ins).join("") + "</div>" +
      '<div class="ed-r2">' +
        g([["p", "본문", "", "", 1], ["h3", "큰 제목", "", "", 1], ["h4", "작은 제목", "", "", 1]]) +
        g([["b", "B", "굵게", "굵게(Ctrl+B)", 1], ["i", "I", "기울임", "기울임(Ctrl+I)", 1], ["u", "U", "밑줄", "밑줄(Ctrl+U)", 1], ["s", "S", "취소선", "취소선", 1], ["fc", '<span class="fc-a">A<i></i></span>', "글자색", "글자색"]]) +
        g([["ul", edIco("ul"), "점 목록", "점 목록", 1], ["ol", edIco("ol"), "번호 목록", "번호 목록", 1]]) +
        '<span class="ed-g ed-hist" role="group">' + fm(["un", edIco("un"), "되돌리기", "되돌리기(Ctrl+Z)"]) + fm(["re", edIco("re"), "다시 실행", "다시 실행(Ctrl+Shift+Z)"]) + "</span>" +
      "</div>" +
      (sv ? '<button type="button" class="sv-m" data-cmd="sv">저장</button>' : "") +
      '<input type="file" accept="image/*" hidden class="sed-file"></div>';
  }
  // getEd() = 지금 쓰는 편집 상자, changed() = 글이 바뀔 때, up.n = 올리는 중인 이미지 수, x.sv = 저장
  function edTools(bar, file, getEd, changed, up, x) {
    x = x || {};
    var savedRange = null, savedEd = null;
    function keepSel() { var e = getEd(), s = window.getSelection(); savedEd = e; savedRange = e && s.rangeCount && e.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null; }
    function restoreSel() { var e = savedEd || getEd(); savedEd = null; if (!e) return; if (document.activeElement !== e) e.focus(); if (savedRange) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange); savedRange = null; } }
    // Chrome은 목록·제목으로 바꾸면 커서를 줄 맨 앞으로 보냄 → 글자 위치로 기억했다가 되돌림
    // 12/2: 빈 새 줄에서 제목·목록을 누르면 커서가 앞 줄 끝으로 튀던 문제 → 문서 전체 글자 위치 대신 '몇 번째 줄의 몇 번째 글자'로 기억
    function keepCaret(fn) {
      var ed = getEd(), s = window.getSelection(), tb = topBlock(), idx = -1, off = -1, nb;
      function textOff(root) { var r = document.createRange(); r.selectNodeContents(root); r.setEnd(s.anchorNode, s.anchorOffset); return r.toString().length; }
      if (s.rangeCount && s.isCollapsed && tb && ed.contains(s.anchorNode)) { idx = [].indexOf.call(ed.childNodes, tb); off = textOff(tb); }
      fn();
      if (idx < 0 || !(nb = ed.childNodes[idx])) return;
      if (s.rangeCount && s.isCollapsed && nb.contains(s.anchorNode) && textOff(nb) === off) return;   // Chrome이 이미 제자리에 둠
      var w = document.createTreeWalker(nb, NodeFilter.SHOW_TEXT), n, left = off, r2 = document.createRange();
      while ((n = w.nextNode())) { if (left <= n.nodeValue.length) { r2.setStart(n, left); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); return; } left -= n.nodeValue.length; }
      var d = nb; while (d.firstElementChild && !/^BR$/.test(d.firstElementChild.tagName)) d = d.firstElementChild;   // 빈 줄: 그 줄(목록이면 첫 항목) 맨 앞
      if (d.nodeType === 1) { r2.selectNodeContents(d); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); }
    }
    function topBlock() { var ed = getEd(), s = window.getSelection(), n = s.rangeCount ? s.anchorNode : null; while (n && n.parentNode !== ed) n = n.parentNode; return n && ed && n.parentNode === ed ? n : null; }
    bar.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });   // 누를 때 편집 상자 커서를 잃지 않게
    bar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-cmd]"); if (!b) return;
      var c = b.getAttribute("data-cmd");
      if (c === "sv") { if (x.sv) x.sv(); return; }
      if (!getEd()) { toast("글을 쓸 칸을 먼저 눌러 주세요"); return; }
      if (c === "fc") { if (colPop) { closeCol(); return; } keepSel(); openCol(b); return; }
      if (c !== "img" && c !== "ln") restoreSel();
      if (c === "h3" || c === "h4") { var tb = topBlock(), same = tb && tb.tagName === c.toUpperCase(); keepCaret(function () { document.execCommand("formatBlock", false, same ? "<p>" : "<" + c + ">"); }); }
      else if (c === "p") { var tp = topBlock(); if (tp && /^H\d$/.test(tp.tagName)) keepCaret(function () { document.execCommand("formatBlock", false, "<p>"); }); else if (tp && tp.tagName === "BLOCKQUOTE") unQuote(tp); }
      else if (c === "b") document.execCommand("bold");
      else if (c === "i") document.execCommand("italic");
      else if (c === "u") document.execCommand("underline");
      else if (c === "s") document.execCommand("strikeThrough");
      else if (c === "ul") keepCaret(function () { document.execCommand("insertUnorderedList"); });
      else if (c === "ol") keepCaret(function () { document.execCommand("insertOrderedList"); });
      else if (c === "un") document.execCommand("undo");
      else if (c === "re") document.execCommand("redo");
      else if (c === "qt") { var tq = topBlock(); if (tq && tq.tagName === "BLOCKQUOTE") unQuote(tq); else keepCaret(function () { document.execCommand("formatBlock", false, "<blockquote>"); }); }
      else if (c === "hr") { var th = topBlock(); if (th && /^(UL|OL)$/.test(th.tagName)) { toast("목록 밖에서 넣어 주세요"); return; } document.execCommand("insertHTML", false, "<hr><p><br></p>"); }
      else if (c === "co") { if (getEd().closest(".callout")) { toast("콜아웃 안에는 콜아웃을 넣을 수 없어요"); return; } toggleCallout(); }
      else if (c === "img") { if (!canImg()) return; keepSel(); file.click(); }
      else if (c === "ln") { keepSel(); openLinkPick(); }
      changed(); edState();
    });
    function canImg() { var e0 = getEd(); var s0 = window.getSelection(), an0 = s0.rangeCount ? s0.anchorNode : null; if (e0 && (e0.closest(".callout") || (an0 && an0.parentElement && an0.parentElement.closest(".callout") && e0.contains(an0)))) { toast("콜아웃 밖에서 넣어 주세요"); return false; } return true; }
    function unQuote(q) {   // 인용 풀기: 먼저 브라우저 기록(되돌리기 가능)으로, 안 되면 직접 문단으로
      document.execCommand("outdent");
      var t = topBlock(); if (t && t.nodeType !== 1 || t && !/^(P|H\d|UL|OL|BLOCKQUOTE|DIV|FIGURE|HR)$/.test(t.tagName)) { document.execCommand("formatBlock", false, "<p>"); t = topBlock(); }   // 풀린 글이 맨 글자로 남으면 문단으로
      if (t && t.tagName === "BLOCKQUOTE" && t === q) { var p = document.createElement("p"); p.innerHTML = q.innerHTML.replace(/^<p>|<\/p>$/g, "") || "<br>"; q.parentNode.replaceChild(p, q); var r = document.createRange(); r.selectNodeContents(p); r.collapse(false); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
    }
    // 켜진 서식 표시 + 되돌리기·다시 실행 흐리게(브라우저 기록에 남은 게 없으면)
    function edState() {
      if (!bar.isConnected) return;
      var ed = getEd(), s = window.getSelection(), inEd = ed && s.rangeCount && ed.contains(s.anchorNode), tb = inEd ? topBlock() : null, an = inEd ? s.anchorNode : null;
      function q(cmd) { try { return inEd && document.queryCommandState(cmd); } catch (e) { return false; } }
      function up1(k, on) { var b = bar.querySelector('[data-cmd="' + k + '"]'); if (b) { b.classList.toggle("on", !!on); if (b.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", on ? "true" : "false"); } }
      var tag = tb && tb.nodeType === 1 ? tb.tagName : "";
      up1("p", inEd && !/^(H\d|BLOCKQUOTE|UL|OL)$/.test(tag)); up1("h3", tag === "H3"); up1("h4", tag === "H4"); up1("qt", tag === "BLOCKQUOTE");
      up1("b", q("bold")); up1("i", q("italic")); up1("u", q("underline") || (an && an.parentElement && an.parentElement.closest(".u-l"))); up1("s", q("strikeThrough"));
      var li = an && an.parentElement ? an.parentElement.closest("ul,ol") : null; up1("ul", li && li.tagName === "UL" && ed.contains(li)); up1("ol", li && li.tagName === "OL" && ed.contains(li));
      var cs = an && an.parentElement ? an.parentElement.closest('span[class*="c-"]') : null, cc = cs && ed.contains(cs) ? (/(?:^|\s)c-([a-z]+)(?:\s|$)/.exec(cs.className) || [])[1] : "";
      var fa = bar.querySelector(".fc-a"); if (fa) fa.className = "fc-a" + (cc ? " c-" + cc : "");
      [["un", "undo"], ["re", "redo"]].forEach(function (k) { var b = bar.querySelector('[data-cmd="' + k[0] + '"]'); if (!b) return; var en = true; try { en = document.queryCommandEnabled(k[1]); } catch (e) {} b.disabled = !en; });
    }
    document.addEventListener("selectionchange", function () { if (bar.isConnected) edState(); });
    // 글자색: Notion 글자색 이름만(저장 때 <span color="…">). 고른 글자 안의 다른 색은 벗기고 새 색 하나로 감쌈
    var colPop = null;
    function closeCol() { if (colPop) { colPop.remove(); colPop = null; document.removeEventListener("mousedown", colOut, true); } }
    function colOut(e) { if (colPop && !colPop.contains(e.target) && !e.target.closest('[data-cmd="fc"]')) closeCol(); }
    function openCol(btn) {
      var s = window.getSelection(); if (!s.rangeCount || s.isCollapsed || !getEd().contains(s.anchorNode)) { toast("색을 바꿀 글자를 먼저 골라 주세요"); return; }
      colPop = document.createElement("div"); colPop.className = "ed-pop"; colPop.setAttribute("role", "menu"); colPop.setAttribute("aria-label", "글자색");
      colPop.innerHTML = ED_COLORS.map(function (c) { return '<button type="button" role="menuitem" data-col="' + c[0] + '" aria-label="' + c[1] + '" title="' + c[1] + '"><span class="' + (c[0] ? "c-" + c[0] : "") + '">가</span></button>'; }).join("");
      document.body.appendChild(colPop);
      var r = btn.getBoundingClientRect(), pw = colPop.offsetWidth, ph = colPop.offsetHeight, up2 = r.top > window.innerHeight / 2;
      colPop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left + r.width / 2 - pw / 2)) + "px";
      colPop.style.top = (up2 ? r.top - ph - 6 : r.bottom + 6) + "px";
      colPop.addEventListener("mousedown", function (e) { e.preventDefault(); });
      colPop.addEventListener("click", function (e) { var k = e.target.closest("[data-col]"); if (!k) return; closeCol(); restoreSel(); setColor(k.getAttribute("data-col")); changed(); edState(); });
      document.addEventListener("mousedown", colOut, true);
    }
    function setColor(c) {
      var s = window.getSelection(); if (!s.rangeCount || s.isCollapsed) return;
      var ed = getEd(), r = s.getRangeAt(0), wrap = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
      var outer = wrap.closest('span[class*="c-"]');   // 이미 색 있는 글자 전체를 골랐으면 그 덩어리째 바꿈(색이 겹겹이 쌓이지 않게)
      if (outer && ed.contains(outer) && r.toString() === outer.textContent) { r = document.createRange(); r.selectNode(outer); s.removeAllRanges(); s.addRange(r); }
      if (!c) { clearColor(s, r); return; }
      var tmp = document.createElement("div"); tmp.appendChild(r.cloneContents());
      [].forEach.call(tmp.querySelectorAll('span[class*="c-"]'), function (x) { x.className = x.className.replace(/(?:^|\s)c-[a-z]+(?=\s|$)/g, "").trim(); if (!x.className) { while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x); x.remove(); } });
      if (!tmp.innerHTML) return;
      document.execCommand("insertHTML", false, c ? '<span class="c-' + c + '">' + tmp.innerHTML + "</span>" : tmp.innerHTML);
    }
    // (12/8 단 쌤 "텍스트를 흰 색으로 바꾸는 건 왜 동작하지 않지?") '기본'(색 빼기): insertHTML은 지운 자리의 색을 브라우저가 되살려 그대로 회색이 됨 → 색 덩어리를 직접 쪼개 고른 부분만 꺼냄
    var TXC = /(?:^|\s)c-[a-z]+(?=\s|$)/g, TXT = /(?:^|\s)c-[a-z]+(?=\s|$)/;   // 글자색만(c-gray_bg 같은 배경은 그대로)
    function clearColor(s, r) {
      var ed = getEd(), mk = document.createElement("span"), frag = r.extractContents();
      [].forEach.call(frag.querySelectorAll('span[class*="c-"]'), function (x) { x.className = x.className.replace(TXC, "").trim(); if (!x.className) { while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x); x.remove(); } });
      mk.appendChild(frag); r.insertNode(mk);
      function cut(anc, back) {   // anc 안에서 mk 앞(또는 뒤)을 같은 껍데기째 떼어 anc 밖으로
        var q = document.createRange(); if (back) { q.setStartAfter(mk); q.setEnd(anc, anc.childNodes.length); } else { q.setStart(anc, 0); q.setEndBefore(mk); }
        var f = q.extractContents(); if (!f.textContent && !(f.querySelector && f.querySelector("img"))) return;
        var w = anc.cloneNode(false); w.appendChild(f); anc.parentNode.insertBefore(w, back ? anc.nextSibling : anc);   // 떼어 낸 앞뒤는 원래 색 그대로
      }
      var anc;
      while ((anc = mk.parentElement && mk.parentElement.closest('span[class*="c-"]')) && ed.contains(anc) && TXT.test(anc.className)) {
        cut(anc, false); cut(anc, true);
        anc.className = anc.className.replace(TXC, "").trim();   // 밑줄 같은 다른 모양은 남김
        if (!anc.className) { while (anc.firstChild) anc.parentNode.insertBefore(anc.firstChild, anc); anc.remove(); }
      }
      var blk = mk.parentElement && mk.parentElement.closest("p, li, h2, h3, h4, blockquote");   // 문단 전체에 색이 걸린 경우: 문단 색을 글자 쪽으로 내리고 고른 부분만 뺌
      var bc = blk && ed.contains(blk) && (/(?:^|\s)c-([a-z]+)(?=\s|$)/.exec(blk.className) || [])[1];
      if (bc) {
        [].slice.call(blk.childNodes).forEach(function (n) { if (n === mk || (n.nodeType === 1 && n.tagName === "BR") || (n.nodeType === 3 && !n.nodeValue)) return; var w = document.createElement("span"); w.className = "c-" + bc; blk.insertBefore(w, n); w.appendChild(n); });
        blk.className = blk.className.replace(TXC, "").trim(); if (!blk.className) blk.removeAttribute("class");
      }
      var first = mk.firstChild, last = mk.lastChild;
      while (mk.firstChild) mk.parentNode.insertBefore(mk.firstChild, mk); var par = mk.parentNode; mk.remove();
      [].forEach.call(par.querySelectorAll ? par.querySelectorAll("span") : [], function (x) { if (!x.className && !x.attributes.length) { while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x); x.remove(); } else if (!x.textContent && !x.querySelector("img,br")) x.remove(); });
      if (first && first.parentNode) { var nr = document.createRange(); nr.setStartBefore(first); nr.setEndAfter(last.parentNode ? last : first); s.removeAllRanges(); s.addRange(nr); }
      if (par.normalize) par.normalize();
    }
    // (12/3 z6 단 쌤) 콜아웃 아이콘: 아이콘을 누르면 고르는 창. 저장 때 data-icon으로 Notion 콜아웃 아이콘이 됨
    var CO_ICONS = ["💡", "📌", "✅", "⚠️", "❗", "🚫", "ℹ️", "📣", "📝", "⭐", "🔥", "👉", "💬", "🏋️", "⏰"];
    function openIco(ic) {
      closeCol(); var co = ic.closest(".callout");
      colPop = document.createElement("div"); colPop.className = "ed-pop ico-pop"; colPop.setAttribute("role", "menu"); colPop.setAttribute("aria-label", "콜아웃 아이콘");
      colPop.innerHTML = CO_ICONS.map(function (c) { return '<button type="button" role="menuitem" data-ico="' + c + '" aria-label="' + c + '">' + c + "</button>"; }).join("");
      document.body.appendChild(colPop);
      var r = ic.getBoundingClientRect(), pw = colPop.offsetWidth, ph = colPop.offsetHeight, up2 = r.bottom + ph + 8 > window.innerHeight;
      colPop.style.left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.left)) + "px"; colPop.style.top = (up2 ? r.top - ph - 6 : r.bottom + 6) + "px";
      colPop.addEventListener("mousedown", function (e) { e.preventDefault(); });
      colPop.addEventListener("click", function (e) { var k = e.target.closest("[data-ico]"); if (!k) return; var v = k.getAttribute("data-ico"); ic.textContent = v; co.setAttribute("data-icon", v); closeCol(); changed(); });
      document.addEventListener("mousedown", colOut, true);
    }
    function toggleCallout() {
      var ed = getEd(), tb = topBlock(); if (!tb) { document.execCommand("insertHTML", false, '<div class="callout c-gray_bg" data-icon="💡"><span class="ico" contenteditable="false">💡</span><div class="callout-b"><p><br></p></div></div>'); return; }
      if (tb.nodeType === 1 && tb.classList.contains("callout")) {
        var inner = tb.querySelector(".callout-b") || tb, frag = document.createDocumentFragment();
        [].slice.call(inner.childNodes).forEach(function (x) { if (!(x.classList && x.classList.contains("ico"))) frag.appendChild(x); });
        tb.parentNode.replaceChild(frag, tb); return;
      }
      if (tb.nodeType === 1 && tb.classList.contains("lockbox")) return;
      var co = document.createElement("div"); co.className = "callout c-gray_bg"; co.setAttribute("data-icon", "💡");
      co.innerHTML = '<span class="ico" contenteditable="false">💡</span><div class="callout-b"></div>';
      ed.replaceChild(co, tb);
      var p = tb.nodeType === 1 && /^(P|H\d|UL|OL|DIV)$/.test(tb.tagName) ? tb : (function () { var x = document.createElement("p"); x.appendChild(tb); return x; })();
      co.querySelector(".callout-b").appendChild(p);
      var r = document.createRange(); r.selectNodeContents(p); r.collapse(false); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    }
    // 이미지(12/3 b): 여러 장 · 커서 자리 · 이미지 막대(크기 3단계 · 정렬 · ↑↓ · 바꾸기 · 지우기) · 올릴 때 긴 변 2000px로(작으면 그대로)
    // 사진은 JPEG 품질 0.85, 투명 배경 PNG·도식은 PNG 그대로. 크기·정렬은 figure 속성 data-w(s·m·l) · data-al(c·l)로 갖고 있다가 저장 때 서버가 '이미지 표시' 칸에 기록
    var selFig = null, repl = null, imgBar = document.createElement("div");
    imgBar.className = "sed-bar img-bar"; imgBar.hidden = true; imgBar.setAttribute("role", "toolbar"); imgBar.setAttribute("aria-label", "이미지");
    // (12/3 z6 단 쌤) 크기 = 사진 양옆 손잡이를 끌어서, 자리 = 사진을 끌어서. 정렬은 글자 대신 그림 단추(작게 줄였을 때만)
    // (12/3 z9 단 쌤 "직관성이 떨어져") 워드·노션에서 익숙한 정렬 모양(가운데 맞춤·왼쪽 맞춤 줄)으로
    var AL_IC = { c: '<svg class="ed-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7.5 10.5h9M4 15h16M7.5 19.5h9"/></svg>', l: '<svg class="ed-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 10.5h10M4 15h16M4 19.5h10"/></svg>' };
    imgBar.innerHTML = [["al:c", AL_IC.c, "사진 가운데 두기"], ["al:l", AL_IC.l, "사진 왼쪽에 두기"], "-", ["ed", "편집", "사진 편집(자르기·돌리기)"], ["rep", "바꾸기", "다른 사진으로 바꾸기"], ["del", "지우기"]].map(function (b) { return b === "-" ? '<i class="sep" aria-hidden="true"></i>' : '<button type="button" data-im="' + b[0] + '"' + (b[2] ? ' aria-label="' + b[2] + '" title="' + b[2] + '"' : "") + (/^al:/.test(b[0]) ? ' class="im-al"' : "") + ">" + b[1] + "</button>"; }).join("") + '<button type="button" class="im-done" data-im="done">완료</button>';
    bar.parentNode.insertBefore(imgBar, bar.nextSibling);
    function imgRefresh() {
      if (!selFig) return; var w = selFig.getAttribute("data-w") || "l", al = selFig.getAttribute("data-al") || "c";
      [].forEach.call(imgBar.querySelectorAll("[data-im]"), function (b) {
        var full = w === "l" || +w >= 100, k = b.getAttribute("data-im"), on = !full && k === "al:" + al, dis = k === "ed" && !selFig._src;   // (12/3 z11 단 쌤 "처음 첨부한 뒤 바로 정렬 버튼이 활성화되지 않는데") 정렬은 늘 켬
        b.classList.toggle("on", on); b.disabled = dis;
      });
    }
    // (12/3 n) PC = 네이버처럼 고른 사진 위에 떠 있는 작은 도구(서식 줄은 그대로), 휴대폰 = 아래 서식 줄 자리를 이미지 도구로 바꿈
    var wideMq = window.matchMedia ? window.matchMedia("(min-width: 700px)") : { matches: true };
    function imgPos() {
      if (!selFig || imgBar.hidden) return;
      if (!wideMq.matches) { imgBar.classList.remove("float"); imgBar.style.top = imgBar.style.left = ""; bar.hidden = true; return; }
      imgBar.classList.add("float"); bar.hidden = false;
      var r = (selFig.querySelector("img, .nd-imgk") || selFig).getBoundingClientRect(), bb = bar.getBoundingClientRect(), w = imgBar.offsetWidth, h = imgBar.offsetHeight;
      var top = Math.max(bb.bottom + 8, r.top + 10); if (top + h > r.bottom - 6) top = Math.max(bb.bottom + 8, r.bottom - h - 6);
      imgBar.style.top = Math.round(top) + "px"; imgBar.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))) + "px";
    }
    // (12/3 z6) 크기 손잡이: 고른 사진 양옆에 떠 있음. 끌면 본문 폭의 20~100%(5% 단위), 가운데 정렬이면 양쪽이 같이 움직임
    var rs = document.createElement("div"); rs.className = "im-rs"; rs.hidden = true;
    rs.innerHTML = '<span class="im-h" data-h="l" aria-hidden="true"></span><span class="im-h" data-h="r" aria-hidden="true"></span><b class="im-pct" hidden></b>';
    document.body.appendChild(rs);
    function figImg(f) { return f.querySelector("img, .nd-imgk") || f; }
    function rsPos() {
      if (!selFig || !selFig.isConnected) { rs.hidden = true; return; }
      var r = figImg(selFig).getBoundingClientRect(); rs.hidden = false;
      rs.style.left = Math.round(r.left) + "px"; rs.style.top = Math.round(r.top) + "px"; rs.style.width = Math.round(r.width) + "px"; rs.style.height = Math.round(r.height) + "px";
    }
    function figW(f) { var w = f.getAttribute("data-w") || "l"; return w === "l" ? 100 : w === "m" ? 75 : w === "s" ? 50 : Math.min(100, Math.max(20, +w || 100)); }
    function setW(f, p) { if (p >= 100) { f.setAttribute("data-w", "l"); f.setAttribute("data-al", "c"); f.classList.remove("wp"); f.style.removeProperty("--w"); } else { f.setAttribute("data-w", String(p)); f.classList.add("wp"); f.style.setProperty("--w", p + "%"); } }
    rs.addEventListener("pointerdown", function (e) {
      var h = e.target.closest(".im-h"); if (!h || !selFig) return; e.preventDefault();
      var f = selFig, ed = f.parentNode, box = ed.getBoundingClientRect(), left = f.getAttribute("data-al") === "l", pct = rs.querySelector(".im-pct"), p0 = figW(f), p = p0;
      try { h.setPointerCapture(e.pointerId); } catch (x) {}
      rs.classList.add("drag"); pct.hidden = false;
      function mv(ev) {
        var raw = left ? (ev.clientX - box.left) / box.width : Math.abs(ev.clientX - (box.left + box.width / 2)) * 2 / box.width;
        if (left && h.getAttribute("data-h") === "l") raw = p0 / 100;   // 왼쪽 정렬일 때 왼쪽 손잡이는 움직이지 않음
        p = Math.max(20, Math.min(100, Math.round(raw * 20) * 5));
        setW(f, p); pct.textContent = p >= 100 ? "전체" : p + "%"; rsPos(); imgPos();
      }
      function upx() { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", upx); h.removeEventListener("pointercancel", upx); rs.classList.remove("drag"); pct.hidden = true; if (p !== p0) { imgRefresh(); changed(); } }
      h.addEventListener("pointermove", mv); h.addEventListener("pointerup", upx); h.addEventListener("pointercancel", upx);
    });
    // (12/3 z6) 자리 옮기기: 고른 사진을 누른 채 위아래로 끌면 놓을 자리에 선이 보이고, 놓으면 그 자리로
    var dropLn = document.createElement("div"); dropLn.className = "im-drop"; dropLn.hidden = true; document.body.appendChild(dropLn);
    rs.addEventListener("pointerdown", function (e) {
      if (e.target.closest(".im-h") || !selFig) return; e.preventDefault();
      var f = selFig, ed = f.parentNode, y0 = e.clientY, x0 = e.clientX, moving = false, tgt = null;
      try { rs.setPointerCapture(e.pointerId); } catch (x) {}
      function spot(y) {   // y 아래 첫 블록 앞(그 블록 가운데보다 위면). 없으면 맨 끝
        var kids = [].filter.call(ed.children, function (k) { return k !== f; }), i, r;
        for (i = 0; i < kids.length; i++) { r = kids[i].getBoundingClientRect(); if (y < r.top + r.height / 2) return { before: kids[i], y: r.top - 4 }; }
        r = kids.length ? kids[kids.length - 1].getBoundingClientRect() : ed.getBoundingClientRect(); return { before: null, y: r.bottom + 4 };
      }
      function mv(ev) {
        if (!moving && Math.abs(ev.clientY - y0) + Math.abs(ev.clientX - x0) < 8) return;
        if (!moving) { moving = true; f.classList.add("moving"); rs.classList.add("move"); }
        tgt = spot(ev.clientY); var b = ed.getBoundingClientRect();
        dropLn.hidden = false; dropLn.style.left = Math.round(b.left) + "px"; dropLn.style.width = Math.round(b.width) + "px"; dropLn.style.top = Math.round(tgt.y - 1) + "px";
        if (ev.clientY < 70) window.scrollBy(0, -12); else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 12);
      }
      function upx() {
        rs.removeEventListener("pointermove", mv); rs.removeEventListener("pointerup", upx); rs.removeEventListener("pointercancel", upx);
        dropLn.hidden = true; f.classList.remove("moving"); rs.classList.remove("move");
        if (moving && tgt && tgt.before !== f.nextElementSibling) { ed.insertBefore(f, tgt.before); if (!f.nextSibling) ed.insertAdjacentHTML("beforeend", "<p><br></p>"); f.classList.add("flash"); setTimeout(function () { f.classList.remove("flash"); }, 220); changed(); }
        rsPos(); imgPos();
      }
      rs.addEventListener("pointermove", mv); rs.addEventListener("pointerup", upx); rs.addEventListener("pointercancel", upx);
    });
    window.addEventListener("scroll", function () { imgPos(); rsPos(); }, { passive: true }); window.addEventListener("resize", function () { imgPos(); rsPos(); });
    function imgSelect(f) {
      if (selFig && selFig !== f) selFig.classList.remove("sel"); selFig = f; f.classList.add("sel"); imgBar.hidden = false; imgRefresh(); imgPos(); rsPos();
      if (!store("tbw_imtip")) { store("tbw_imtip", "1"); toast("사진을 끌면 자리가, 양옆 손잡이를 끌면 크기가 바뀌어요"); }
    }
    function imgClear() { if (selFig) selFig.classList.remove("sel"); selFig = null; imgBar.hidden = true; imgBar.classList.remove("float"); bar.hidden = false; rs.hidden = true; }
    imgBar.addEventListener("mousedown", function (e) { if (e.target.closest("button")) e.preventDefault(); });
    imgBar.addEventListener("click", function (e) {
      var b = e.target.closest("[data-im]"); if (!b || !selFig || b.disabled) return; var k = b.getAttribute("data-im"), f = selFig, par = f.parentNode;
      if (k.indexOf("w:") === 0) { f.setAttribute("data-w", k.slice(2)); if (k === "w:l") f.setAttribute("data-al", "c"); }
      else if (k.indexOf("al:") === 0) { var w0 = f.getAttribute("data-w") || "l"; if (w0 === "l" || +w0 >= 100) setW(f, 60); f.setAttribute("data-al", k.slice(3)); }   // (z11) 꽉 찬 사진이면 60%로 줄이며 자리 잡음
      else if (k === "up" || k === "dn") { var sib = k === "up" ? f.previousElementSibling : f.nextElementSibling; if (sib) { par.insertBefore(f, k === "up" ? sib : sib.nextSibling); f.classList.add("flash"); setTimeout(function () { f.classList.remove("flash"); }, 220); f.scrollIntoView({ block: "nearest" }); } }
      else if (k === "rep") { repl = f; file.multiple = false; file.click(); }
      else if (k === "ed") { var src = f._src; if (!src) return; imgEdit(src, {}).then(function (out) { if (!out) return; addFiles([out], f); }); return; }
      else if (k === "del") { var nx = f.nextSibling; f.remove(); imgClear(); undoToast("이미지를 뺐어요", function () { par.insertBefore(f, nx); changed(); }); }
      else if (k === "done") { imgClear(); return; }
      imgRefresh(); rsPos(); changed();
    });
    document.addEventListener("mousedown", function (e) { if (selFig && imgBar.isConnected && !e.target.closest("figure.newimg, .sed-bar, .im-rs")) imgClear(); });
    document.addEventListener("touchstart", function (e) { if (selFig && imgBar.isConnected && !e.target.closest("figure.newimg, .sed-bar, .im-rs")) imgClear(); }, { passive: true });
    window.addEventListener("hashchange", function () { rs.hidden = true; dropLn.hidden = true; setTimeout(function () { if (!bar.isConnected) { rs.remove(); dropLn.remove(); } }, 0); });
    function undoToast(msg, fn) {
      var t = $("undo-t"); if (t) t.remove(); t = document.createElement("div"); t.id = "undo-t"; t.setAttribute("role", "status");
      t.innerHTML = "<span></span><button type=\"button\">되돌리기</button>"; t.firstChild.textContent = msg; document.body.appendChild(t);
      var h = setTimeout(function () { t.remove(); }, 5000); t.querySelector("button").onclick = function () { clearTimeout(h); t.remove(); fn(); };
    }
    function imgPrep(f) {   // → Promise {url, b64, mime}
      return new Promise(function (ok, no) {
        var url = URL.createObjectURL(f), im = new Image();
        im.onload = function () {
          var sc = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.round(im.naturalWidth * sc), h = Math.round(im.naturalHeight * sc), cv = document.createElement("canvas"), png = f.type === "image/png", d;
          cv.width = w; cv.height = h; var cx = cv.getContext("2d");
          if (png) { cx.drawImage(im, 0, 0, w, h); d = cv.toDataURL("image/png"); if (d.length > 8.5e6) png = false; }
          if (!png) { cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h); cx.drawImage(im, 0, 0, w, h); d = cv.toDataURL("image/jpeg", 0.85); }
          ok({ url: url, b64: d.split(",")[1], mime: png ? "image/png" : "image/jpeg" });
        };
        im.onerror = function () { no(new Error("이 사진은 열 수 없어요")); };
        im.src = url;
      });
    }
    function placeFig(fig, after) {   // 커서 자리: 문단 맨 앞이면 위, 가운데면 문단을 둘로 나눠 그 사이, 끝이면 아래, 커서가 없으면 칸 맨 끝
      var ed = getEd(), s = window.getSelection(), tb = topBlock();
      if (after) { after.parentNode.insertBefore(fig, after.nextSibling); return; }
      if (!tb || (tb.nodeType === 1 && (tb.classList.contains("newimg") || tb.classList.contains("lockbox")))) { ed.insertBefore(fig, tb ? tb.nextSibling : null); return; }
      if (tb.tagName === "P" && s.rangeCount && ed.contains(s.anchorNode)) {
        var r = s.getRangeAt(0), pre = document.createRange(), post = document.createRange(); pre.selectNodeContents(tb); pre.setEnd(r.startContainer, r.startOffset); post.selectNodeContents(tb); post.setStart(r.endContainer, r.endOffset);
        var atStart = !pre.toString().trim(), atEnd = !post.toString().trim();
        if (atStart && !atEnd) { ed.insertBefore(fig, tb); return; }
        if (!atEnd) { var np = document.createElement("p"); np.appendChild(post.extractContents()); ed.insertBefore(np, tb.nextSibling); ed.insertBefore(fig, np); return; }
      }
      ed.insertBefore(fig, tb.nextSibling);
    }
    file.multiple = true;
    file.addEventListener("change", function () {
      var fs = [].slice.call(this.files || []); this.value = ""; file.multiple = true; var rp = repl; repl = null; if (!fs.length) return;
      restoreSel(); addFiles(fs, rp);
    });
    // (12/3 n) 사진 넣기 하나로: 사진 단추 · 끌어다 놓기 · 붙여넣기 · 편집 뒤 바꾸기(rp = 바꿀 그림). 여러 장이면 차례로 이미지 블록
    function addFiles(fs, rp) {
      fs = fs.filter(function (f) { return f && /^image\//.test(f.type); }); if (!fs.length) { toast("사진 파일만 넣을 수 있어요"); return; }
      var chain = Promise.resolve(), prev = null;
      (rp ? [fs[0]] : fs).forEach(function (f) {
        chain = chain.then(function () {
          return imgPrep(f).then(function (P) {
            var fig = rp || document.createElement("figure");
            fig._src = f;   // 편집(자르기·돌리기)할 원본. 문서에서 다시 불러온 그림은 없음 → 편집 단추 흐리게
            if (rp) { var im0 = fig.querySelector("img, .nd-imgk"); if (im0) im0.outerHTML = '<img alt="" src="' + P.url + '">'; fig.removeAttribute("data-fid"); if (!fig.querySelector(".up-st")) fig.insertAdjacentHTML("beforeend", '<span class="up-st">올리는 중…</span>'); }
            else {
              // (12/3 z11 단 쌤 "기본값을 꽉 찬 사진으로 쓰는 사람은 거의 없을 거 같은데") 새 사진은 60%·가운데로 들어감
              fig.className = "newimg wp"; fig.contentEditable = "false"; fig.setAttribute("data-w", "60"); fig.setAttribute("data-al", "c"); fig.style.setProperty("--w", "60%");
              fig.innerHTML = '<img alt="" src="' + P.url + '"><input class="cap" placeholder="사진 설명과 출처" aria-label="사진 설명과 출처" maxlength="300"><span class="up-st">올리는 중…</span>';
              placeFig(fig, prev); prev = fig; var ed2 = getEd(); if (!fig.nextSibling) ed2.insertAdjacentHTML("beforeend", "<p><br></p>");
              fig.querySelector("input").addEventListener("input", changed);
            }
            up.n++;
            api("img", { data: P.b64, mime: P.mime }).then(function (r) { fig.setAttribute("data-fid", r.fid); var st = fig.querySelector(".up-st"); if (st) st.remove(); changed(); })
              .catch(function (e) { var st = fig.querySelector(".up-st"); if (st) st.textContent = "올리지 못했어요: " + e.message; }).then(function () { up.n--; });
          }, function (e) { toast(e.message); });
        });
      });
      chain.then(function () { if (prev) { imgSelect(prev); prev.scrollIntoView({ block: "nearest" }); } else if (rp) imgSelect(rp); changed(); });
    }
    // 다른 문서 링크: 위키 문서를 찾아 고르기
    function openLinkPick() {
      var pk = document.createElement("div"); pk.className = "lpick";
      pk.innerHTML = '<div class="lpick-in"><input type="search" placeholder="문서 이름 또는 주소 붙여넣기" aria-label="문서 찾기 또는 주소"><div class="lpick-l"></div><button type="button" class="btn ghost">닫기</button></div>';
      document.body.appendChild(pk);
      var inp = pk.querySelector("input"), list = pk.querySelector(".lpick-l");
      function draw() {
        var v = inp.value.trim(), uu = urlOf(v), hits = uu ? [] : v ? search(v) : S.docs.slice().sort(function (a, b) { return a.title < b.title ? -1 : 1; });
        if (uu) { list.innerHTML = '<button type="button" class="lp-url" data-url="' + esc(uu) + '"><span class="dim">이 주소로 잇기</span><br>' + esc(uu) + "</button>"; return; }
        list.innerHTML = hits.slice(0, 30).map(function (x) { return '<button type="button" data-id="' + x.id + '">' + esc(x.title) + (x.kind ? ' <span class="dim">' + esc(x.kind) + "</span>" : "") + "</button>"; }).join("") || '<p class="dim">찾는 문서가 없어요</p>';
      }
      inp.addEventListener("input", draw); draw(); inp.focus(); setTimeout(function () { if (document.activeElement !== inp) inp.focus(); }, 50);
      function done() { pk.remove(); }
      pk.addEventListener("click", function (e) {
        var bu = e.target.closest("[data-url]"); if (bu) { done(); restoreSel(); putUrl(bu.getAttribute("data-url")); changed(); return; }
        var b = e.target.closest("[data-id]");
        if (!b) { if (e.target === pk || e.target.closest(".btn")) { done(); restoreSel(); } return; }
        var x = docById(b.getAttribute("data-id")), u = x && /notion\.(so|com|site)/.test(x.src || "") ? x.src : "https://www.notion.so/" + x.id;
        done(); restoreSel();
        var s = window.getSelection();
        if (s.rangeCount && !s.isCollapsed) document.execCommand("createLink", false, "#/d/" + x.id);
        else { document.execCommand("insertHTML", false, '<a class="in" href="#/d/' + x.id + '" data-u="' + esc(u) + '">' + esc(x.title) + "</a>"); document.execCommand("insertText", false, " "); }
        changed();
      });
      pk.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); done(); restoreSel(); } if (e.key === "Enter" && e.target === inp) { e.preventDefault(); var f0 = list.querySelector("button"); if (f0) f0.click(); } });
    }
    // (12/3 z6 단 쌤) 주소 링크: 주소를 붙여넣거나 링크 창에 넣으면 링크로. 우리 위키 문서 주소면 문서 링크(이름)로
    function urlOf(v) { v = String(v || "").trim(); if (/\s/.test(v)) return ""; if (/^www\.[^\s.]+\.[^\s]+$/i.test(v)) v = "https://" + v; return /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(v) ? v : ""; }
    function putUrl(u) {
      var s = window.getSelection(), m = /#\/d\/([0-9a-f]{32})/.exec(u), d = m && /teambutfit\.github\.io|localhost/.test(u) ? docById(m[1]) : null;
      if (d) { var su = /notion\.(so|com|site)/.test(d.src || "") ? d.src : "https://www.notion.so/" + d.id; if (s.rangeCount && !s.isCollapsed) document.execCommand("createLink", false, "#/d/" + d.id); else { document.execCommand("insertHTML", false, '<a class="in" href="#/d/' + d.id + '" data-u="' + esc(su) + '">' + esc(d.title) + "</a>"); document.execCommand("insertText", false, " "); } return; }
      if (s.rangeCount && !s.isCollapsed) document.execCommand("createLink", false, u);
      else { document.execCommand("insertHTML", false, '<a href="' + esc(u) + '">' + esc(u) + "</a>"); document.execCommand("insertText", false, " "); }
    }
    // 여러 줄 붙여넣기: 브라우저 insertHTML은 목록 안에서 모양이 뒤엉킴 → 지금 줄을 커서에서 나누고 그 사이에 블록을 끼움
    function insertBlocks(html) {
      var ed = getEd(), s = window.getSelection(); if (!s.rangeCount) return;
      var r = s.getRangeAt(0); r.deleteContents();
      var tb = topBlock(), tmp = document.createElement("div"); tmp.innerHTML = html;
      var nodes = [].slice.call(tmp.childNodes); if (!nodes.length) return;
      var lastNode = nodes[nodes.length - 1];
      if (!tb || tb.nodeType !== 1 || tb.classList.contains("lockbox")) { nodes.forEach(function (n) { ed.appendChild(n); }); }
      else {
        var tail = document.createRange(); tail.setStart(r.startContainer, r.startOffset); tail.setEnd(tb, tb.childNodes.length);
        var rest = tail.extractContents(), restBox = rest.firstChild && rest.firstChild.nodeType === 1 && rest.childNodes.length === 1 && rest.firstChild.tagName === tb.tagName ? rest.firstChild : null;
        var after = tb.nextSibling;
        nodes.forEach(function (n) { ed.insertBefore(n, after); });
        if (rest.textContent.trim()) { var rb = restBox || (function () { var x = document.createElement(/^(UL|OL)$/.test(tb.tagName) ? tb.tagName : "P"); x.appendChild(rest); return x; })(); ed.insertBefore(rb, after); }
        if (!tb.textContent.trim() && !tb.querySelector("img")) tb.remove();
      }
      var rr = document.createRange(); rr.selectNodeContents(lastNode); rr.collapse(false); s.removeAllRanges(); s.addRange(rr);
    }
    // 편집 상자 하나에 붙여넣기·끌어 놓기·링크 누름 처리를 붙임
    function bind(ed) {
      ed.addEventListener("paste", function (e) {
        var cd = e.clipboardData; if (!cd) return;
        e.preventDefault();
        var pf = [].slice.call(cd.files || []).filter(function (f) { return /^image\//.test(f.type); });   // (12/3 n) 캡처·사진 붙여넣기 → 이미지 블록
        if (pf.length) { if (canImg()) addFiles(pf); return; }
        var pu = urlOf(cd.getData("text/plain")); if (pu) { putUrl(pu); changed(); return; }
        var out = cleanPaste(cd.getData("text/html"), cd.getData("text/plain"));
        if (out.single != null) document.execCommand("insertText", false, out.single);
        else insertBlocks(out.html);
        changed();
      });
      // (12/3 n) 사진 끌어다 놓기: 놓은 자리에 커서를 두고 이미지 블록으로(여러 장이면 차례로)
      ed.addEventListener("dragover", function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); ed.classList.add("drop-on"); } });
      ed.addEventListener("dragleave", function () { ed.classList.remove("drop-on"); });
      ed.addEventListener("drop", function (e) {
        ed.classList.remove("drop-on");
        if (!(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length)) return;
        e.preventDefault();
        var fs = [].slice.call(e.dataTransfer.files);
        ed.focus();
        var r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
        if (!r && document.caretPositionFromPoint) { var cp = document.caretPositionFromPoint(e.clientX, e.clientY); if (cp) { r = document.createRange(); r.setStart(cp.offsetNode, cp.offset); } }
        if (r && ed.contains(r.startContainer)) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
        if (canImg()) addFiles(fs);
      });
      ed.addEventListener("dragstart", function (e) { if (e.target.closest && e.target.closest("figure.newimg")) e.preventDefault(); });
      ed.addEventListener("click", function (e) { var ic = e.target.closest(".callout .ico"); if (ic && ed.contains(ic) && !ic.closest(".lockbox")) { e.preventDefault(); openIco(ic); return; } var a = e.target.closest("a"); if (a) e.preventDefault(); var fg = e.target.closest("figure.newimg"); if (fg && ed.contains(fg)) imgSelect(fg); else if (selFig) imgClear(); });
      ed.addEventListener("keydown", function (e) { if (e.key === "Escape" && selFig) { e.preventDefault(); imgClear(); } });
      ed.addEventListener("input", changed);
    }
    return { bind: bind };
  }
  // 문서 뼈대 제목(가장 큰 급의 개요·목적·방법·구성·관련 문서) 아래 칸 안 제목은 뼈대보다 한 단계 낮게 보이게(#49, 12/2)
  // items = [{lv, t}] 저장된 급 → 화면 급 배열. 칸마다 가장 큰 칸 안 제목이 뼈대+1이 되도록 칸 전체를 같은 만큼 내림(이미 ###로 쓴 칸은 그대로)
  var SKN = /^(개요|목적|방법|구성|관련 ?문서)$/;
  function skLv(items) {
    var out = items.map(function (x) { return x.lv; }); if (!items.length) return out;
    var top = Math.min.apply(null, out), g = null, gs = [];
    items.forEach(function (x, i) {
      var nm = String(x.t || "").replace(/^[^가-힣A-Za-z]+/, "").replace(/\s+/g, " ").trim();
      if (x.lv === top && nm === "각주") { g = null; return; }   // (12/2 y) 문서 끝 '각주'는 뼈대 밖 맨 위 제목
      if (x.lv === top) { x.sk = SKN.test(nm) || x.gb; g = []; gs.push(g); } else if (g) g.push(i);   // (12/8 단 쌤 "문서 수정 단계에서는 정상적으로 보이는데") 맨 위 급 제목은 이름과 상관없이 모두 같은 급: 노션 단계 그대로(주의사항·필수 준수사항이 개요 밑으로 밀리던 것 고침)   // (12/3 z6) 회색 큰 제목(gb)도 뼈대: 틀 이름을 바꾸거나 새로 더한 큰 제목이 아래 단계로 밀리지 않게
    });
    gs.forEach(function (g) {
      if (!g.length) return; var mn = Math.min.apply(null, g.map(function (i) { return out[i]; })), sh = Math.max(0, top + 1 - mn);
      g.forEach(function (i) { out[i] += sh; });
    });
    return out;
  }
  // 목차를 쓰는 중에도 바로 갱신: 화면의 제목(h2~h4)과 열린 문단 제목 칸에서 나무위키식 1. / 1.1. 번호
  function liveToc(scope, nav) {
    if (!scope || !nav) return;
    var hs = [].filter.call(scope.querySelectorAll("h2, h3, h4, .sed-t"), function (x) {
      return !x.hidden && !x.closest("[hidden], .hub-tail, .lockbox, .callout, nav") && (x.tagName === "INPUT" ? x.value.trim() : secText(x));
    });
    if (hs.length < 2) return;
    function lv(x) { return x.tagName === "INPUT" ? +x.getAttribute("data-lv") : +x.tagName.slice(1); }
    var el2 = skLv(hs.map(function (x) { return { lv: lv(x), t: x.tagName === "INPUT" ? x.value : secText(x), gb: !!x.closest(".nd-e") }; }));
    var top = Math.min.apply(null, el2), cnt = [0, 0, 0];
    nav.innerHTML = "<b>목차</b>" + hs.map(function (x, i) {
      var k = Math.min(el2[i] - top, 2), t = x.tagName === "INPUT" ? x.value.trim() : secText(x); cnt[k]++; for (var z = k + 1; z < 3; z++) cnt[z] = 0;
      var no = /^\s*\d+(\.\d+)*[.)]?\s/.test(t) ? "" : cnt.slice(0, k + 1).map(function (c) { return c || 1; }).join(".") + ".";
      return '<a class="l' + (k + 1) + '" data-ti="' + i + '" role="button">' + (no ? '<span class="no">' + no + "</span> " : "") + esc(t) + "</a>";
    }).join("");
    nav.onclick = function (e) { var a = e.target.closest("[data-ti]"); if (!a) return; e.preventDefault(); e.stopPropagation(); var el = hs[+a.getAttribute("data-ti")]; if (el && el.isConnected) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  }
  function cleanPaste(html, text) {
    function para(t) { return "<p>" + esc(t).replace(/\n/g, "<br>") + "</p>"; }
    if (html && /<(ul|ol|li|p|div|br|h\d|tr)[\s>]/i.test(html)) {
      var doc = new DOMParser().parseFromString(html, "text/html"), out = [], buf = "";
      [].forEach.call(doc.querySelectorAll("style,script,meta,title"), function (x) { x.remove(); });
      function flush() { var t = buf.replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/^\n+|\n+$/g, ""); if (t) out.push(para(t)); buf = ""; }
      function list(el) {
        var tag = el.tagName.toLowerCase();
        return "<" + tag + ">" + [].map.call(el.children, function (li) {
          if (li.tagName !== "LI") return "";
          var own = li.cloneNode(true), sub = "";
          [].forEach.call(own.querySelectorAll("ul,ol"), function (x) { x.remove(); });
          [].forEach.call(li.querySelectorAll(":scope > ul, :scope > ol"), function (x) { sub += list(x); });
          return "<li>" + esc(own.textContent.replace(/\s+/g, " ").trim()) + sub + "</li>";
        }).join("") + "</" + tag + ">";
      }
      (function walk(n) {
        [].forEach.call(n.childNodes, function (c) {
          if (c.nodeType === 3) { buf += c.nodeValue.replace(/\s*\n\s*/g, " "); return; }
          if (c.nodeType !== 1) return;
          var t = c.tagName;
          if (t === "BR") { buf += "\n"; return; }
          if (t === "UL" || t === "OL") { flush(); out.push(list(c)); return; }
          if (t === "TR") { flush(); buf = [].map.call(c.children, function (td) { return td.textContent.replace(/\s+/g, " ").trim(); }).join(" | "); flush(); return; }   // 표 한 줄 = 한 줄(칸 안 문단 때문에 쪼개지지 않게)
          if (/^(P|DIV|H\d|LI|TR|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|TABLE|TBODY|FIGURE)$/.test(t)) { flush(); walk(c); flush(); return; }
          if (t === "TD" || t === "TH") { walk(c); buf += " "; return; }
          if (t === "IMG") return;
          walk(c);
        });
      })(doc.body);
      flush();
      if (out.length === 1 && /^<p>/.test(out[0]) && out[0].indexOf("<br>") < 0) return { single: doc.body.textContent.replace(/\s+/g, " ").trim() };
      return { html: out.join("") };
    }
    text = String(text || "").replace(/\r\n?/g, "\n");
    if (text.indexOf("\n") < 0) return { single: text };
    var lines = text.split("\n"), parts = [], cur = null;
    lines.forEach(function (l) {
      var m = /^\s*(?:([-*•·▪◦])|(\d+)[.)])\s+(.*)$/.exec(l);
      if (m) { var tag = m[1] ? "ul" : "ol"; if (!cur || cur.tag !== tag) { cur = { tag: tag, items: [] }; parts.push(cur); } cur.items.push(m[3]); return; }
      cur = null;
      if (l.trim() === "") { parts.push(null); return; }
      var last = parts[parts.length - 1];
      if (last && last.p != null) last.p += "\n" + l; else parts.push({ p: l });
    });
    return { html: parts.filter(Boolean).map(function (x) { return x.p != null ? para(x.p) : "<" + x.tag + ">" + x.items.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("") + "</" + x.tag + ">"; }).join("") };
  }

  // ── 새 문서 · 보관 ─────────────────────────────────────────────
  function loadOpts() { return S.opts ? Promise.resolve(S.opts) : api("meta").then(function (j) { S.opts = j.options; return S.opts; }); }
  // 새 문서(12/2 단 쌤): 양식 대신 바로 틀이 보이는 편집 화면. 이름 → 종류·등급 한 줄 → 대표 이미지+목차 → 개요·목적(콜아웃)·방법·구성
  // [임시 저장] = 상태 '임시 저장'(편집하는 분만 보임) / [SOP로 올리기] = 'SOP'. 등급 기본 1
  // (12/2 단 쌤) 분류 다섯, 나누는 기준 = 어떻게 관리하나. 이름·순서·아이콘은 이 배열 한 곳에서. wide = 대문에서 가로로 긴 카드
  // (12/8 단 쌤 "제품 공간 VM CS") 분류 넷. 옛 철학·서비스·운영·조직은 보관 문서에만 남음
  var KIND_CONF = [{ k: "제품", icon: "b-k-prod.svg", subs: [{ t: "수업" }, { t: "장비" }, { t: "상품" }] }, { k: "공간", icon: "b-k-space.svg" }, { k: "VM", icon: "b-k-vm.svg" }, { k: "CS", icon: "b-k-svc.svg" }];
  var KINDS = KIND_CONF.map(function (x) { return x.k; });
  function chipRow(nm, list, val) { var st = list.length && list[0].n; return '<div class="chips sm' + (st ? " stack" : "") + '">' + list.map(function (o) { return '<label><input type="radio" name="' + nm + '" value="' + esc(o.v) + '"' + (o.v === val ? " checked" : "") + "><span>" + (o.n ? '<i class="gn">' + esc(o.n) + "</i>" : "") + esc(o.l) + "</span></label>"; }).join("") + "</div>"; }
  function plainMd(t) {
    var out = [], list = null;
    String(t || "").replace(/\r/g, "").replace(/ /g, " ").split("\n").forEach(function (l) {
      var m = /^\s*(?:[-*•·]|(\d+)[.)])\s+(.*)$/.exec(l);
      if (m) { var it = (m[1] ? "1. " : "- ") + escMd(m[2].trim()); if (list) list.push(it); else { list = [it]; out.push(list); } return; }
      list = null; if (l.trim()) out.push(escMd(l.trim()).replace(/^([#>+\-]|\d+\.)/, "\\$1"));
    });
    return out.map(function (x) { return Array.isArray(x) ? x.join("\n") : x; }).join("\n\n");
  }
  // 글쓰기(12/2 x): 상단바 오른쪽 [임시 저장 | N] [SOP로 올리기] · 종류·등급은 올리기 층에서 · 임시 저장해도 화면에 머묾(#/w/문서id)
  // 이 기기 자동 저장: 새 글 = tbw_new, 임시 저장한 글 = tbw_new:문서id (칸마다 글 하나)
  var NEW_KEY = "tbw_new";
  function hmOf(t) { var w = new Date(t); return ("0" + w.getHours()).slice(-2) + ":" + ("0" + w.getMinutes()).slice(-2); }
  function loadMy(force) {
    if (!S.user) return Promise.resolve(null);
    if (!force && S.my && Date.now() - (S.myAt || 0) < 20000) return Promise.resolve(S.my);
    return api("my").then(function (j) { S.my = { draft: j.draft || [], made: j.made || [], edited: j.edited || [] }; S.myAt = Date.now(); return S.my; }).catch(function () { return S.my || null; });
  }
  // [SOP로 올리기] 확인 층(글쓰기 화면과 임시 저장 문서 화면에서 같이 씀). o = { co, name, kind, grade, onGo(vals, setMsg) → Promise }
  function pubLayer(o) {
    var old = $("pub"); if (old) old.remove();
    var ob = $("pubbk"); if (ob) ob.remove();
    var L = o.set ? "확인" : o.co ? "SOP로 올리기" : "검토 요청", st = { kind: o.kind || "", grade: o.grade || "1" }, busy = false;
    var bk = document.createElement("div"); bk.id = "pubbk"; bk.className = "pub-bk";
    var el = document.createElement("div"); el.id = "pub"; el.className = "pub"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", L);
    el.innerHTML = '<div class="pub-h"><span class="pub-tt">' + (o.set ? (o.co ? "분류·등급 고르기" : "분류 고르기") : L) + '</span><button type="button" class="pub-x" aria-label="닫기">' + X_SVG + "</button></div>" +
      '<p class="pub-nm"><span>문서 이름</span><span class="pub-v">' + esc(o.name || "") + "</span></p>" +
      '<div class="pub-r" id="pub-k"><span class="nd-l">분류' + (o.co && !st.kind ? '<em class="req"> · 골라 주세요</em>' : "") + "</span>" + chipRow("kind", kindChips(), st.kind) + "</div>" +
      (o.set && !o.co ? "" : '<div class="pub-r"><span class="nd-l">등급</span>' + (o.co ? chipRow("grade", GRADES, st.grade) : '<p class="dim gtip">3 누구나 보고, 일반 계정도 고침</p>') + "</div>") +   // (12/3 z17) 설정 줄에서 열면 회사 밖 계정은 분류만
      (o.co || o.set ? "" : '<div class="pub-r"><label class="nd-l" for="pub-c">한마디</label><textarea id="pub-c" maxlength="200" rows="2" placeholder="검토하는 분께 한마디"></textarea></div>') +
      '<p class="msg pub-m" role="status"></p><div class="pub-a"><button type="button" class="btn ghost" data-pub="x">취소</button><button type="button" class="btn pub-go" data-pub="go">' + L + "</button></div>";
    document.body.appendChild(bk); document.body.appendChild(el);
    var btn = $("pubbtn");
    if (btn && window.innerWidth > 480) { var rr = btn.getBoundingClientRect(); el.style.right = Math.max(8, Math.round(document.documentElement.clientWidth - rr.right)) + "px"; }
    var msg = el.querySelector(".pub-m");
    function close() { document.removeEventListener("keydown", onKey, true); el.remove(); bk.remove(); if (o.onClose) o.onClose(st); }
    function onKey(e) { if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); close(); } }
    document.addEventListener("keydown", onKey, true);
    bk.onclick = function () { if (!busy) close(); };
    el.addEventListener("change", function (e) {
      if (e.target.name === "kind") { st.kind = e.target.value; var r0 = el.querySelector(".req"); if (r0) r0.remove(); if (o.onPick) o.onPick(st); }
      if (e.target.name === "grade") { st.grade = e.target.value; if (o.onPick) o.onPick(st); }
    });
    el.addEventListener("click", function (e) {
      if (e.target.closest(".pub-x")) { if (!busy) close(); return; }
      var b = e.target.closest("[data-pub]"); if (!b || busy) return;
      if (b.getAttribute("data-pub") === "x") { close(); return; }
      if (o.co && !st.kind && !o.set) { msg.className = "msg bad"; msg.textContent = "분류를 골라 주세요"; $("pub-k").scrollIntoView({ block: "nearest" }); return; }
      if (o.pre) { var pm = o.pre(); if (pm) { msg.className = "msg"; msg.textContent = pm; return; } }
      busy = true; [].forEach.call(el.querySelectorAll(".pub-a .btn"), function (x) { x.disabled = true; });
      b.textContent = o.co ? "올리는 중…" : "요청하는 중…"; msg.textContent = ""; msg.className = "msg";
      var c = $("pub-c");
      Promise.resolve(o.onGo({ kind: st.kind, grade: o.co ? st.grade : "3", note: c ? c.value.trim() : "" }, function (t, bad) { msg.className = "msg" + (bad ? " bad" : ""); msg.textContent = t || ""; }))
        .then(function () { close(); }, function () { busy = false; [].forEach.call(el.querySelectorAll(".pub-a .btn"), function (x) { x.disabled = false; }); b.textContent = L; });
    });
    var f0 = el.querySelector("input:checked") || el.querySelector("input,textarea,button"); if (f0 && f0.type !== "radio") try { f0.focus(); } catch (e) {}
    return { close: close };
  }
  // (12/3 z6 단 쌤 "틀을 절대 못 깨게 하는 건 반대") 새 문서 틀 = 한 편집 상자 안의 보통 제목·콜아웃·문단. 제목을 고치거나 지우고 새 제목을 더해도 됨
  // 저장은 body.md 하나(서버가 '## 제목'을 회색 큰 제목으로 바꿔 Notion 본문에 씀)
  var ND_SEC = [["개요", "s1", "이게 무엇인지 한두 줄로 적어 주세요"], ["목적", "s2", "왜 하는지 적어 주세요"], ["방법", "s3", "어떻게 하는지 순서대로 적어 주세요"], ["구성", "s4", "무엇이 있는지 적고, 관련 문서를 링크로 이어 주세요"]];
  function ndTpl(b) {   // b = 옛 칸별 자동 저장(s1·co·s2·s3·s4)이 있으면 그 글을 틀에 채움
    b = b || {};
    function blk(h, ph) { h = String(h || "").trim(); if (!h.replace(/<br\s*\/?>/g, "").trim()) return '<p data-ph="' + esc(ph) + '"><br></p>'; return /^<(p|div|ul|ol|h\d|figure|blockquote)\b/i.test(h) ? h : "<p>" + h + "</p>"; }
    return ND_SEC.map(function (s) {
      return "<h3>" + s[0] + "</h3>" + (s[0] === "목적" ? '<div class="callout c-gray_bg" data-icon="💡"><span class="ico" contenteditable="false">💡</span><div class="callout-b">' + blk(b.co, "가장 중요한 한마디를 적어 주세요") + "</div></div>" : "") + blk(b[s[1]], s[2]);
    }).join("");
  }
  // (12/3 z17 단 쌤 "편집 기능을 사용하면 글쓰기 모드로 들어가서 변경돼야 할 거야") 문서 편집 = 글쓰기 화면(#/e/문서id)
  // 본문 = 서버 md에서 맨 위 '단'(목차·대표 이미지 <columns>)을 뺀 나머지. 저장은 문단 편집과 같은 save(updates + base 충돌 확인), 바뀐 블록만 보냄
  var EDIT_KEY = "tbw_edit:";
  function edSplit(md) {
    md = String(md || "").replace(/\r\n?/g, "\n");
    var pre = "", rest = md, ci = /^\s*<columns>/.test(md) ? md.indexOf("</columns>") : -1;
    if (ci >= 0) { pre = md.slice(0, ci + 10); rest = md.slice(ci + 10); }
    return { md: md, pre: pre, body: rest.replace(/^\s*\n/, "").replace(/\s+$/, "") };
  }
  function edLeadK(C) {   // 대표 이미지 블록 번호: 첫 제목 위 첫 이미지, 없으면 첫 제목 바로 아래 이미지(NFM.toHtml lead와 같은 규칙)
    function im(c) { return !!c && c.kind === "lock" && /^(!\[|<image[\s>])/.test(c.raw.trim()) && !/wiki-image-placeholder/i.test(c.raw); }
    for (var i = 0; i < C.length && C[i].kind !== "h"; i++) if (im(C[i])) return i;
    if (i < C.length) { var k = i + 1; while (k < C.length && C[k].kind === "empty") k++; if (im(C[k])) return k; }
    return -1;
  }
  function edCnt(h, n) { var c = 0, i = -1; while (c < 2 && (i = h.indexOf(n, i + 1)) >= 0) c++; return c; }
  // 바뀐 곳만: 앞뒤 같은 줄을 빼고 맨 바깥 블록 경계까지 넓힘(손대지 않은 사진·표 블록은 다시 쓰지 않음). 고칠 글이 문서에 한 번만 있을 때까지 넓힘
  function edDiff(full, oldB, newB) {
    var oL = oldB.split("\n"), nL = newB ? newB.split("\n") : [], p = 0, s = 0;
    while (p < oL.length && p < nL.length && oL[p] === nL[p]) p++;
    while (s < oL.length - p && s < nL.length - p && oL[oL.length - 1 - s] === nL[nL.length - 1 - s]) s++;
    var C = NFM.chunks(oL), R = [], at = 0, oE = oL.length - s, a = 0, b;
    C.forEach(function (c) { at += c.gap.length; R.push([at, at + c.lines.length]); at += c.lines.length; });
    if (!R.length) return { o: oldB, n: newB };
    b = R.length - 1;
    R.forEach(function (r, i) { if (r[0] <= p) a = i; });
    for (var i = R.length - 1; i >= 0; i--) if (R[i][1] >= oE) b = i;
    if (a > b) b = a;
    function o() { return oL.slice(R[a][0], R[b][1]).join("\n"); }
    while (edCnt(full, o()) !== 1 && (a > 0 || b < R.length - 1)) { if (a > 0) a--; if (b < R.length - 1) b++; }
    var tail = oL.length - R[b][1];
    return { o: o(), n: nL.slice(R[a][0], nL.length - tail).join("\n") };
  }
  function viewNew(name, wid, eid, ej) {
    setMode("page"); q.value = ""; title(eid ? "편집" : wid ? "이어 쓰기" : "새 문서");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    if (!canWrite()) { main.innerHTML = note(eid ? "로그인한 뒤에 고칠 수 있어요." : "로그인한 뒤에 만들 수 있어요.", "bad"); return; }
    if (eid && !ej) {   // (z17) 편집: 서버 본문을 새로 받음(마지막 저장 시각 base 포함)
      var here = location.hash; main.innerHTML = '<article class="doc">' + skel() + "</article>"; S.edFrom = S.prevHash || "";
      fetchDoc(eid, true).then(function (j) { if (location.hash === here) viewNew("", "", eid, j); }, function (e) {
        if (location.hash === here) main.innerHTML = '<article class="doc">' + note(e.kind === "not_found" ? "문서를 찾을 수 없거나 볼 권한이 없어요." : e.message, "bad") + "</article>";
      });
      return;
    }
    var E = null;
    if (eid) {
      if (!canEditDoc(ej.doc)) { main.innerHTML = note("이 문서를 고칠 권한이 없어요.", "bad"); return; }
      if (ej.truncated) { main.innerHTML = note("문서가 길어서 여기서는 고칠 수 없어요. Notion에서 고쳐 주세요.", "bad"); return; }
      E = edSplit(ej.md); E.j = ej; E.t0 = ej.doc.title; E.draft = ej.doc.status === "임시 저장"; title(ej.doc.title + " 편집");
      E.lead = NFM.toHtml(ej.md, Object.assign({ lead: true }, NOPT)).lead;
    }
    var co = isStaff(), sopL = co ? "SOP로 올리기" : "검토 요청";   // 회사 밖 계정: 등급 3 고정, [SOP로 올리기] 대신 [검토 요청](임시 저장 + 제보 한 줄)
    var W = { id: wid || eid || "", base: E ? ej.base : null, savedAt: 0, kind: E ? ej.doc.kind || "-" : S.pendKind || "", grade: E ? ej.doc.grade || "1" : "1" }; S.pendKind = "";
    if (E) W.sent = { title: E.t0, status: ej.doc.status, kind: W.kind, grade: W.grade };
    function key() { return E ? EDIT_KEY + W.id : W.id ? NEW_KEY + ":" + W.id : NEW_KEY; }
    if (wid && !store(NEW_KEY + ":" + wid)) { location.replace("#/e/" + wid); return; }   // 이 기기에 쓰던 칸이 없으면 서버 본문으로 편집 화면(12/3 z17, 전에는 문서 화면)
    function ed(k, ph) { return '<div class="nd-e sed-b body" contenteditable="true" spellcheck="false" data-k="' + k + '" data-ph="' + esc(ph) + '"></div>'; }
    var leadFig = E && E.lead ? '<figure class="lead nd-img"><label class="ph" tabindex="0" role="button" aria-label="대표 이미지 바꾸기"><img alt="" src="' + esc(E.lead.src) + '"><span class="nd-ch">바꾸기</span><input type="file" accept="image/*" hidden></label></figure>'
      : '<figure class="lead empty nd-img"><label class="ph" tabindex="0" role="button" aria-label="대표 이미지 올리기(세로 3:4, 선택)"><span class="ph-i" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span><b>대표 이미지</b><span class="ph-s"><span class="ph-k">눌러서 올리기 · </span>세로 3:4 · 선택</span><input type="file" accept="image/*" hidden></label></figure>';
    main.innerHTML = '<form class="nd2' + (E ? " nd-edit" : "") + '" id="nd" autocomplete="off">' +
      '<div class="nd-resume sed-draft" id="nd-res" hidden></div>' +
      '<p class="nd-auto" role="status"><span>이 기기에 자동 저장돼요</span></p>' +
      '<input id="n-title" class="nd-t" maxlength="200" placeholder="문서 이름" aria-label="문서 이름" value="' + esc(E ? E.t0 : name || "") + '">' +
      '<p class="msg bad nd-terr" id="n-terr" role="alert" hidden>문서 이름을 적어 주세요</p>' +
      '<p class="nd-set"><button type="button" class="nd-sb" data-w="set" aria-haspopup="dialog"></button></p>' +   // (12/3 z17 단 쌤 "분류, 등급을 설정하는 게 안 보여") 제목 아래 설정 줄
      '<div class="dtop two">' + leadFig +
      '<nav class="toc"><b>목차</b></nav></div>' +
      edBar(false) +
      (E ? "" : '<p class="nd-tip">틀은 예시예요. 제목을 고치거나 지우고, 큰 제목으로 새 칸을 더해도 돼요.</p>') +
      '<div class="body nd-b">' + ed("md", "여기에 쓰세요") + "</div>" +
      '<p class="msg" id="n-msg" role="status"></p></form>';
    var f = $("nd"), pic = null, cur = null, busy = false, up = { n: 0 }, dt = null, auto = f.querySelector(".nd-auto span"), res = $("nd-res"), pend = false, lastAt = 0;
    var eds = [].slice.call(f.querySelectorAll(".nd-e"));
    // (z17) 편집: 문단 편집과 같은 md → 편집 상자 변환(fillEditor). 손대지 않은 블록은 저장 때 원문 그대로
    var st = null, leadK = -1, base0 = "";
    function edFill(lines) {
      st = fillEditor(eds[0], lines); st.dgap = [""]; leadK = -1;
      // 대표 이미지 블록이 본문에 있으면(맨 위 단이 없는 문서) 편집 상자에서는 숨기고 위 칸에 보여 줌. 자리는 그대로 지킴
      if (E.lead && !/!\[|<image[\s>]/.test(E.pre)) { var k = edLeadK(st.C), le = k >= 0 && eds[0].querySelector('[data-k="' + k + '"]'); if (le) { leadK = k; le.hidden = true; le.classList.add("nd-leadk"); } }
    }
    function edNow(imgs) {
      var s = serializeEditor(eds[0], st, imgs || []).replace(/^\n+/, "");
      if (leadK >= 0 && !eds[0].querySelector('[data-k="' + leadK + '"]')) s = st.C[leadK].raw + (s ? "\n\n" + s : "");   // 숨긴 대표 이미지가 통째 지우기로 빠졌으면 맨 앞에 되붙임
      return s;
    }
    function dirtyE() { return edNow() !== base0 || $("n-title").value.trim() !== E.t0 || !!pic || W.kind !== W.sent.kind || W.grade !== W.sent.grade; }
    if (E) { edFill(E.body ? E.body.split("\n") : []); base0 = edNow(); }
    else { eds[0].innerHTML = ndTpl(); phSync(eds[0]); }
    function ndBody() { var c = eds[0].cloneNode(true); [].forEach.call(c.querySelectorAll("h3, h4, .ico"), function (h) { if (h.classList.contains("ico") || ND_SEC.some(function (s) { return s[0] === h.textContent.trim(); })) h.remove(); }); return !!(c.textContent.trim() || c.querySelector("img, figure")); }
    function phTidy() { var E = eds[0], seen = {}; [].forEach.call(E.querySelectorAll("[data-ph]"), function (x) { var k = x.getAttribute("data-ph"); if (x.textContent.trim() || x.querySelector("img") || seen[k]) { x.removeAttribute("data-ph"); x.classList.remove("ph-on"); } else seen[k] = 1; }); phSync(E); }
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {}
    // 상단바 오른쪽 버튼(글쓰기 화면에서만)
    var wb = document.createElement("div"); wb.id = "wbar"; wb.className = "wbar";
    // (z17) SOP 문서 편집은 [저장] 하나(상태·등급·분류는 그대로, 바꾸는 건 문서 설정). 임시 저장 문서는 새 글과 같은 두 단추
    if (E && !E.draft) wb.innerHTML = '<button type="button" class="wb-p" id="pubbtn" data-w="save">저장</button>';
    else wb.innerHTML = '<span class="wb-d"><button type="button" class="wb-b" data-w="draft">임시 저장</button><button type="button" class="wb-n" data-w="list" hidden></button></span><button type="button" class="wb-p" id="pubbtn" data-w="pub">' + sopL + "</button>";
    $("sbtn").parentNode.insertBefore(wb, $("sbtn")); document.documentElement.classList.add("writing");
    function cnt() { var n = S.my ? S.my.draft.length : 0, b = wb.querySelector(".wb-n"); if (!b) return; b.hidden = !n; b.textContent = n || ""; b.setAttribute("aria-label", "임시 저장한 문서 " + n + "개 보기"); }
    loadMy().then(cnt);
    function toc() { var nv = f.querySelector(".toc"); if (f.querySelectorAll(".nd-b h3, .nd-b h4").length < 2) nv.innerHTML = "<b>목차</b>"; liveToc(f.querySelector(".nd-b"), nv); }   // (12/3 z6) 제목을 지워 둘 미만이면 목차를 비움
    // 이어 쓰기 막대가 떠 있는 동안은 편집 칸을 흐리게 잠가 두고(쓴 글이 자동 저장되지 않아 사라지는 것을 막음), 둘 중 하나를 누르면 풂(12/2 y, K2)
    function lock(on) { f.classList.toggle("nd-lock", on); $("n-title").readOnly = on; eds.forEach(function (x) { x.setAttribute("contenteditable", on ? "false" : "true"); }); }
    function snap() { var b = {}; eds.forEach(function (x) { b[x.getAttribute("data-k")] = x.innerHTML; }); var o = { t: $("n-title").value, kind: W.kind, grade: W.grade, b: b, at: Date.now() }; if (E) { o.md = serializeEditor(eds[0], st, []); o.base = W.base; } return o; }   // (z17) 편집: 서버 본문이 그새 바뀌면 innerHTML 대신 md로 다시 채움
    function hasText() { return !!($("n-title").value.trim() && $("n-title").value.trim() !== (name || "")) || ndBody(); }
    function label() { auto.textContent = (W.savedAt ? "임시 저장 " + hmOf(W.savedAt) + (lastAt ? " · " : "") : "") + (lastAt ? "자동 저장 " + hmOf(lastAt) : W.savedAt ? "" : "이 기기에 자동 저장돼요"); }
    function keep(now) {
      clearTimeout(dt);
      function go1() { if (busy === "done" || pend) return; if (E && !dirtyE()) { store(key(), null); lastAt = 0; label(); return; } if (E || hasText()) { var o = snap(); store(key(), JSON.stringify(o)); lastAt = o.at; label(); } }
      if (now) go1(); else dt = setTimeout(go1, 700);
    }
    function changed() { phTidy(); toc(); keep(); }
    function put(o) {
      $("n-title").value = o.t || (E ? E.t0 : name) || ""; W.kind = o.kind || (E ? W.kind : ""); W.grade = o.grade || (E ? W.grade : "1");
      eds.forEach(function (x) {
        var ob = o.b || {}; x.innerHTML = ob.md != null ? ob.md : ndTpl(ob);   // (12/3 z6) 옛 칸별 자동 저장은 틀에 채워 한 상자로
        // 기기에 남긴 이미지는 미리보기 주소가 끊김 → 올려 둔 것은 자리표시로, 못 올린 것은 버림
        [].forEach.call(x.querySelectorAll("figure.newimg"), function (g) { if (!g.getAttribute("data-fid")) { g.remove(); return; } var im = g.querySelector("img"); if (im) im.outerHTML = '<span class="nd-imgk">이미지(올려 둠)</span>'; var st = g.querySelector(".up-st"); if (st) st.remove(); });
      });
      lastAt = o.at || 0; phTidy(); label(); toc(); setLine();
    }
    var T = edTools(f.querySelector(".sed-bar"), f.querySelector(".sed-file"), function () { return cur; }, changed, up);
    eds.forEach(function (x) { T.bind(x); x.addEventListener("focus", function () { cur = x; }); });
    $("n-title").addEventListener("input", function () { if ($("n-title").value.trim()) $("n-terr").hidden = true; keep(); });
    // (z17) 설정 줄: '분류 고르기 · 1등급' → 고르면 '제품 · 2등급'. 누르면 올리기 층을 '확인'으로 열어 고른 값만 W에 담음(저장은 [임시 저장]·[SOP로 올리기]·[저장] 때)
    function setLine() { var b = f.querySelector(".nd-sb"); b.textContent = (W.kind === "-" ? "미분류" : W.kind || "분류 고르기") + (co ? " · " + (W.grade || "1") + "등급" : ""); b.setAttribute("aria-label", "분류" + (co ? "·등급" : "") + " 고르기: " + b.textContent); }
    function openSet() {
      if (busy) return;
      pubLayer({ set: true, co: co, name: $("n-title").value.trim() || "제목 없음", kind: W.kind, grade: W.grade,
        onGo: function (v) { W.kind = v.kind; if (co) W.grade = v.grade || "1"; setLine(); keep(); return Promise.resolve(); } });
    }
    setLine();
    // 다시 열면 이어 쓰기 막대(묻지 않고 바로 불러오지 않음). 임시 저장한 글(#/w)은 바로 이어 씀
    var dr = null; try { dr = JSON.parse(store(key()) || "null"); } catch (e) {}
    if (E && dr && dr.b) {
      // (z17) 편집하다 나간 글: [이어 쓰기 / 버리기] 팝업. 고르기 전에는 편집 칸을 잠금. 서버 본문이 그 뒤 바뀌었으면 md로 다시 채우고 덮어쓴다고 알림
      pend = true; lock(true);
      var ew = new Date(dr.at), edm = (ew.getMonth() + 1) + "/" + ew.getDate() + " " + hmOf(dr.at) + " · ‘" + esc(dr.t || E.t0) + "’" + (dr.base && W.base && dr.base !== W.base ? "<br>그 뒤 다른 곳에서 바뀌었어요. 이어 쓰면 그 수정을 덮어써요." : "");
      modal({ t: "저장하지 않은 글이 있어요", m: edm, btns: [{ l: "이어 쓰기", v: 1, go: 1 }, { l: "버리기", v: 0 }] }).then(function (v) {
        if (v === undefined || !f.isConnected) return;
        pend = false; lock(false);
        if (v) { if (dr.base === W.base) put(dr); else { $("n-title").value = dr.t || E.t0; edFill(String(dr.md || "").replace(/^\n+/, "").split("\n")); lastAt = dr.at || 0; phTidy(); label(); toc(); } }
        else store(key(), null);
        eds[0].focus();
      });
    }
    else if (dr && dr.b && !E) {
      if (wid) put(dr);
      else {
        pend = true; lock(true);
        // (12/3 z15) 화면 위 막대 → 팝업. 이어 쓰기 / 새로 쓰기 중 하나를 고르기 전에는 다른 동작 못 함. 새로 쓰기는 한 번 더 물음(돌아가기 → 처음 팝업)
        var drm = (new Date(dr.at).getMonth() + 1) + "/" + new Date(dr.at).getDate() + " " + hmOf(dr.at) + " · ‘" + esc(dr.t || "제목 없음") + "’";
        (function ask1() {
          modal({ t: "쓰던 글이 있어요", m: drm, btns: [{ l: "이어 쓰기", v: "go", go: 1 }, { l: "새로 쓰기", v: "new" }] }).then(function (v) {
            if (!v || !f.isConnected) return;
            if (v === "go") { pend = false; lock(false); put(dr); return; }
            modal({ t: "쓰던 글을 지우고 새로 쓸까요?", m: "지운 글은 되돌릴 수 없어요.", btns: [{ l: "지우고 새로 쓰기", v: 1, go: 1 }, { l: "돌아가기", v: 0 }] }).then(function (v2) {
              if (v2 === undefined || !f.isConnected) return;
              if (v2) { store(key(), null); pend = false; lock(false); $("n-title").focus(); } else ask1();
            });
          });
        })();
      }
    }
    // 다른 화면으로 가거나 창을 닫을 때: 글을 곧바로 기기에 남기고 확인
    var guard = { dirty: function () { return f.isConnected && busy !== "done" && !pend && (E ? dirtyE() : hasText()); }, flush: function () { if (f.isConnected) keep(true); }, msg: "쓰던 글은 이 기기에 저장돼 있어요", leave: "나가기", top: 1 };
    S.editing = guard;
    f.querySelector(".nd-img input").addEventListener("change", onPick);
    f.querySelector(".nd-img .ph").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); var i = this.querySelector("input"); if (i) i.click(); } });   // (12/3 n) 대표 이미지 칸을 키보드로도 누름
    function onPick() {
      var file0 = this.files[0]; this.value = ""; if (!file0) return;
      imgEdit(file0, { ratio: "3:4", lock: true, title: "대표 이미지" }).then(function (file) { if (file) usePick(file); });   // (12/3 n) 사진 편집 창에서 3:4로 자르고(돌리기 가능) 올림
    }
    function usePick(file) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {   // 가운데를 3:4로 잘라 900×1200(편집 창에서 이미 3:4)
        var cv = document.createElement("canvas"); cv.width = 900; cv.height = 1200;
        var r = Math.max(900 / im.naturalWidth, 1200 / im.naturalHeight), w = im.naturalWidth * r, h = im.naturalHeight * r;
        var cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, 900, 1200); cx.drawImage(im, (900 - w) / 2, (1200 - h) / 2, w, h);
        pic = cv.toDataURL("image/jpeg", 0.85).split(",")[1];
        var fig = f.querySelector(".nd-img"); fig.classList.remove("empty");
        fig.querySelector(".ph").innerHTML = '<img alt="" src="' + url + '"><span class="nd-ch">바꾸기</span>'; fig.querySelector(".ph").setAttribute("aria-label", "대표 이미지 바꾸기");
        fig.querySelector(".ph").appendChild(Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true }));
        fig.querySelector(".ph input").addEventListener("change", onPick);
      };
      im.onerror = function () { toast("이 사진은 열 수 없어요"); };
      im.src = url;
    }
    toc(); if (!$("n-title").value) $("n-title").focus(); else eds[0].focus();
    f.addEventListener("submit", function (e) { e.preventDefault(); });
    var msg = $("n-msg");
    // (12/3 z17) 제목이 비면 맨 아래 대신 제목 칸 바로 아래에 빨간 한 줄 + 토스트, 제목 칸으로 올려 포커스(전에는 화면 밖에 떠서 아무 일 없는 것처럼 보였음)
    function needTitle() { if ($("n-title").value.trim()) return false; $("n-terr").hidden = false; toast("문서 이름을 적어 주세요"); try { $("n-title").scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {} $("n-title").focus({ preventScroll: true }); return true; }
    function bodyNow() { var imgs = [], body = {}; eds.forEach(function (x) { body[x.getAttribute("data-k")] = serBlock(x, imgs); }); return { imgs: imgs, body: body }; }
    // 저장 한 번: 처음 = 만들기, 다음부터 = 같은 문서 덮어쓰기(본문 칸만 바꿈, 대표 이미지는 그대로). status 'SOP'면 올리기까지
    function persist(status, vals, noBase) {
      if (E) return persistE(status, vals, noBase);
      var bn = bodyNow(), props = { title: $("n-title").value.trim(), status: status };
      var kind = vals ? vals.kind : W.kind, grade = co ? (vals ? vals.grade : W.grade) || "1" : "3";
      if (kind === "-") props.kind = ""; else if (kind) props.kind = kind; else if (!W.id) props.kind = "";
      props.grade = grade;
      var full = props, send = props;
      if (W.id && W.sent) { send = {}; Object.keys(full).forEach(function (k) { if (full[k] !== W.sent[k]) send[k] = full[k]; }); }   // 바뀐 칸만 보냄(수정 기록이 저장마다 쌓이지 않게)
      var p = W.id ? api("save", { id: W.id, props: send, nb: bn.body, imgs: bn.imgs, base: noBase ? undefined : W.base || undefined }).then(function (r) { W.base = r.base; W.sent = full; return W.id; })
        : api("create", { props: props, body: bn.body, imgs: bn.imgs }).then(function (r) { W.id = r.id; W.base = null; W.sent = full; return r.id; });
      return p.then(function (id) {
        // 대표 이미지는 한 번만 올림(올린 뒤 비움)
        var lp = pic ? api("lead", { id: id, data: pic, cap: "" }).then(function () { pic = null; }).catch(function () { toast("대표 이미지는 문서에서 다시 올려 주세요"); }) : Promise.resolve();
        return lp.then(function () { return id; });
      });
    }
    // (z17) 편집 저장: 문단 편집과 같은 save(updates + base). force = 충돌 뒤 '덮어쓰기'(서버 본문을 새로 받아 그 위에 씀)
    // status 없음 = SOP 문서 [저장](이름만 바뀌면 이름만). status 있음 = 임시 저장 문서의 [임시 저장]·[SOP로 올리기](새 글과 같은 칸 비교)
    function edReload(j) { var sp = edSplit(j.md); E.md = sp.md; E.pre = sp.pre; E.body = sp.body; E.j = j; W.base = j.base; }
    function persistE(status, vals, force) {
      var p0 = force ? fetchDoc(W.id, true).then(edReload) : Promise.resolve();
      return p0.then(function () {
        var imgs = [], now = edNow(imgs), t = $("n-title").value.trim(), full = { title: t }, props = {}, req = { id: W.id, imgs: imgs, sec: "", base: W.base || undefined }, nmd = null;
        full.kind = kOut(vals ? vals.kind : W.kind); full.grade = co ? (vals ? vals.grade : W.grade) || "1" : W.sent.grade;   // (z17) 설정 줄에서 고른 분류·등급도 함께(회사 밖 계정은 등급 그대로)
        if (status) full.status = status;
        Object.keys(full).forEach(function (k) { if (full[k] !== W.sent[k]) props[k] = full[k]; });
        if (Object.keys(props).length) req.props = props;
        if (now !== base0 || (force && now !== E.body)) {
          if (E.body) { var df = edDiff(E.md, E.body, now); req.updates = [{ old_str: df.o, new_str: df.n }]; nmd = E.md.replace(df.o, function () { return df.n; }); }
          else if (E.pre) { req.updates = [{ old_str: E.pre, new_str: E.pre + (now ? "\n\n" + now : "") }]; nmd = E.md.replace(E.pre, function () { return req.updates[0].new_str; }); }
          else { req.full = now; nmd = now; }
        }
        var sent = req.props || req.updates || req.full != null;
        return (sent ? api("save", req) : Promise.resolve(null)).then(function (r) {
          if (r && r.base) W.base = r.base;
          W.sent = Object.assign({}, W.sent, full);
          if (nmd != null) { var sp = edSplit(nmd); E.md = sp.md; E.pre = sp.pre; E.body = sp.body; }
          base0 = now; E.t0 = t;
          if (sent) {   // 문서 화면이 바로 새 글로 그려지게(기기 사본은 지우고 화면 캐시만 바꿈)
            var dd0 = Object.assign({}, E.j.doc, { title: t, kind: full.kind || E.j.doc.kind, grade: full.grade }); if (status) dd0.status = status;
            S.docCache[W.id] = Object.assign({}, E.j, { md: E.md, base: W.base, doc: dd0 }); store("tbw_dc_" + W.id, null);
            var dl = docById(W.id); if (dl) { dl.title = t; if (full.kind) dl.kind = full.kind; dl.grade = full.grade; if (status) dl.status = status; }
          }
          if (!pic) return W.id;
          return api("lead", { id: W.id, data: pic, cap: "" }).then(function () {   // 대표 이미지는 본문 저장 뒤(서버가 그 블록 하나만 바꿈 → 새 시각을 다시 받음)
            pic = null; delete S.docCache[W.id];
            return fetchDoc(W.id, true).then(function (j) { edReload(j); if (busy !== "done" && (E.draft && !status)) { edFill(E.body ? E.body.split("\n") : []); base0 = edNow(); phTidy(); toc(); } });
          }).catch(function () { toast("대표 이미지를 올리지 못했어요. [편집]에서 다시 올려 주세요"); }).then(function () { return W.id; });
        });
      });
    }
    // SOP 문서 [저장]: 다 되면 문서 화면으로(문서 화면에서 들어왔으면 뒤로 가기 = 읽던 자리)
    function leaveEdit() { var h = "#/d/" + W.id, fr = S.edFrom || ""; if (fr.indexOf(h) === 0 || /^#\/(p|b|k)\//.test(fr)) history.back(); else location.replace(h); }
    function saveEdit() {
      if (busy || needTitle()) return;
      if (up.n) { msg.className = "msg"; msg.textContent = "이미지를 올리는 중이에요. 잠시 뒤 눌러 주세요."; return; }
      if (!dirtyE()) { busy = "done"; store(key(), null); if (S.editing === guard) S.editing = null; leaveEdit(); return; }
      var b = wb.querySelector("[data-w=save]"), t0 = b.textContent; busy = true; b.disabled = true; b.textContent = "저장 중…"; msg.textContent = ""; keep(true);
      function run(force) {
        return persistE(null, null, force).then(function () { busy = "done"; store(key(), null); if (S.editing === guard) S.editing = null; toast("저장했어요"); leaveEdit(); }, function (err) {
          if (err && err.kind === "conflict") return askBar("다른 곳에서 바뀌었어요. 내 글로 덮어쓸까요?", [{ l: "덮어쓰기", v: 1, go: 1 }, { l: "그대로 두기", v: 0, esc: 1 }]).then(function (v) { if (v) return run(true); });
          msg.className = "msg bad"; msg.innerHTML = "저장하지 못했어요: " + esc(err && err.message || "") + '<br><span class="dim">쓰신 글은 이 기기에 남아 있어요.</span>';
        });
      }
      run(false).then(function () { if (busy !== "done") { busy = false; b.disabled = false; b.textContent = t0; } });
    }
    function afterDraft(firstId) {
      if (firstId) { store(NEW_KEY, null); try { history.replaceState(history.state, "", "#/w/" + W.id); } catch (e) {} lastHash = "#/w/" + W.id; }
      W.savedAt = Date.now(); keep(true); label();
      if (firstId) { S.my = S.my || { draft: [], made: [], edited: [] }; S.my.draft.unshift({ id: W.id, title: $("n-title").value.trim(), t: new Date().toISOString() }); S.myAt = Date.now(); cnt(); loadList().then(function () { loadMy(true).then(cnt); }); }
    }
    function saveDraft() {
      if (busy || needTitle()) return;
      if (up.n) { msg.className = "msg"; msg.textContent = "이미지를 올리는 중이에요. 잠시 뒤 눌러 주세요."; return; }
      var b = wb.querySelector(".wb-b"), t0 = b.textContent, first = !W.id; busy = true; b.disabled = true; b.textContent = "저장 중…"; msg.textContent = "";
      function run(noBase) {
        return persist("임시 저장", null, noBase).then(function () { afterDraft(first); toast("임시 저장했어요"); }, function (err) {
          if (err && err.kind === "conflict") return askBar("다른 곳에서 바뀌었어요. 내 글로 덮어쓸까요?", [{ l: "덮어쓰기", v: 1, go: 1 }, { l: "그대로 두기", v: 0, esc: 1 }]).then(function (v) { if (v) return run(true); });
          msg.className = "msg bad"; msg.innerHTML = "저장하지 못했어요: " + esc(err && err.message || "") + '<br><span class="dim">쓰신 글은 이 기기에 남아 있어요.</span>';
        });
      }
      run(false).then(function () { busy = false; b.disabled = false; b.textContent = t0; });
    }
    // 올리기 층(SOP로 올리기 / 검토 요청)
    function openPub() {
      if (busy || needTitle()) return;
      msg.textContent = ""; try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
      pubLayer({
        co: co, name: $("n-title").value.trim(), kind: W.kind, grade: W.grade,
        onPick: function (s) { W.kind = s.kind; W.grade = s.grade; keep(); },
        pre: function () { return up.n ? "이미지를 올리는 중이에요. 잠시 뒤 눌러 주세요." : ""; },
        onGo: function (v, say) {
          busy = true; keep(true);
          var sop = co;
          say(sop ? "SOP로 올리는 중…" : "검토 요청하는 중…");
          function run(noBase) {
            return persist(sop ? "SOP" : "임시 저장", v, noBase).then(function (id) {
              var rq = null;
              if (!sop) { var dev = store("tbw_dev"); if (!dev) { dev = Math.random().toString(36).slice(2) + Date.now().toString(36); store("tbw_dev", dev); } rq = api("report", { msg: ("[검토 요청] " + $("n-title").value.trim() + (v.note ? " — " + v.note : "")).slice(0, 1000), doc: id, dev: dev }).then(function () { return true; }, function () { return false; }); }
              busy = "done"; store(NEW_KEY, null); store(NEW_KEY + ":" + id, null); if (E) store(key(), null); if (S.editing === guard) S.editing = null;
              return Promise.all([loadList(), rq]).then(function (a) {
                S.myAt = 0; toast(sop ? "SOP로 올렸어요" : a[1] ? "임시 저장하고 검토를 요청했어요" : "임시 저장했어요. 검토 요청은 [제보]로 다시 보내 주세요");
                go("#/d/" + id);
              });
            }, function (err) {
              if (err && err.kind === "conflict") return askBar("다른 곳에서 바뀌었어요. 내 글로 덮어쓸까요?", [{ l: "덮어쓰기", v: 1, go: 1 }, { l: "그대로 두기", v: 0, esc: 1 }]).then(function (x) { if (x) return run(true); busy = false; throw err; });
              busy = false; say("올리지 못했어요: " + (err && err.message || "") + " 쓰신 글은 이 기기에 남아 있어요.", true); throw err;
            });
          }
          return run(false);
        }
      });
    }
    f.addEventListener("click", function (e) { if (e.target.closest("[data-w=set]")) { e.preventDefault(); openSet(); } });
    wb.addEventListener("click", function (e) {
      var b = e.target.closest("[data-w]"); if (!b) return; var k = b.getAttribute("data-w");
      if (k === "draft") saveDraft(); else if (k === "pub") openPub(); else if (k === "save") saveEdit(); else if (k === "list") go("#/my/draft");
    });
  }
  // SOP 지도(12/3 a): 철학 띠 + 제품·서비스·운영·조직 네 묶음. 버핏서울 계정은 [지도 편집]으로 순서(↑↓·PC 끌기)·소제목·지도에서 빼기를 고침
  // 저장 위치 = 문서 표 '읽는 순서'(숫자) · '지도 소제목' · '지도에서 빼기'. 묶음은 다섯으로 고정, 더 나누는 것은 묶음 안 소제목만
  var MAP_KINDS = KINDS.slice(), MAP_LIM = 20;
  function fmtDay(iso) { var d = new Date(iso); return isNaN(d) ? "" : fmtDate(iso) + "(" + "일월화수목금토"[d.getDay()] + ")"; }
  function mapSort(a, b) { var x = a.order == null ? Infinity : a.order, y = b.order == null ? Infinity : b.order; return x - y || String(a.title || "").localeCompare(String(b.title || ""), "ko"); }
  function mapBuild(kind) {   // 묶음 하나의 모델: blocks[0] = 소제목 없는 문서, 이어서 소제목별. off = 지도에서 뺀 문서
    var docs = S.docs.filter(function (d) { return d.kind === kind; }).sort(mapSort), blocks = [{ name: "", docs: [] }], by = {}, off = [];
    docs.forEach(function (d) {
      if (d.moff) { off.push(d.id); return; }
      var nm = d.msub || ""; if (!nm) { blocks[0].docs.push(d.id); return; }
      if (!by[nm]) { by[nm] = { name: nm, docs: [] }; blocks.push(by[nm]); }
      by[nm].docs.push(d.id);
    });
    return { kind: kind, blocks: blocks, off: off };
  }
  function mapOrds(ids) {   // 위치대로 '읽는 순서'를 다시 매김: 이미 맞는 줄은 그대로 두고 옮긴 줄만 사이값(없으면 +10)
    var out = {}, prev = 0, i, n = ids.length;
    ids.forEach(function (id) { var o = docById(id).order; if (o != null && o > prev) { out[id] = o; prev = o; } else out[id] = null; });
    for (i = 0; i < n; i++) {
      if (out[ids[i]] != null) continue;
      var k = i; while (k < n && out[ids[k]] == null) k++;
      var pv = i ? out[ids[i - 1]] : 0, nx = k < n ? out[ids[k]] : null, m = k - i;
      for (var t = 1; t <= m; t++) out[ids[i + t - 1]] = Math.round((nx != null ? pv + (nx - pv) * t / (m + 1) : pv + 10 * t) * 1e4) / 1e4;
      i = k - 1;
    }
    return out;
  }
  function mapDiff(E) {   // 바뀐 문서 줄만 [{id, ord, sub, off}]
    var items = [];
    MAP_KINDS.forEach(function (k) {
      var M = E[k], ids = [], subOf = {};
      M.blocks.forEach(function (b) { b.docs.forEach(function (id) { ids.push(id); subOf[id] = b.name; }); });
      var ords = mapOrds(ids);
      ids.forEach(function (id) { var d = docById(id); if (ords[id] !== d.order || subOf[id] !== (d.msub || "") || d.moff) items.push({ id: id, ord: ords[id], sub: subOf[id], off: false }); });
      M.off.forEach(function (id) { var d = docById(id); if (!d.moff) items.push({ id: id, off: true }); });
    });
    return items;
  }
  function mapRow(d, ed, rd) {   // rd = 읽은 문서 표(보기에서만): 제목 앞 작은 체크 + 한 단계 흐리게(z18)
    var tag = d.status === "임시 저장" ? ' <span class="draft">· 임시 저장</span>' : "", r = !!(rd && rd[d.id]);
    return '<a href="#/d/' + d.id + '"' + (r ? ' class="rd"' : "") + ">" + (r ? '<span class="map-ck" role="img" aria-label="읽음">' + CK_SVG + "</span>" : "") + (d.icon ? esc(d.icon) + " " : "") + esc(d.title || "제목 없음") + lock(d) + tag + "</a>";
  }
  // (12/3 z18 단 쌤 "팀버핏 로드맵에 선택 버튼이 필요해. 포지션을 선택하고 그 포지션에 맞는 글들을 보여주는 거야") 로드맵 포지션 고르기
  // 맞는 문서 = 대상 포지션에 그 포지션이 있거나, 대상 포지션이 비어 있는(모두에게 해당) 문서. 고른 값은 이 기기에(tbw_rpos)
  // 이름 맞추기: 문서 칸 값과 포지션 이름이 다르게 적혀도 같게 봄(띄어쓰기·끝 '코치' 무시, 예: '헤드코치' = '헤드')
  function posKey(s) { return norm(s).replace(/코치$/, ""); }
  // (z25 단 쌤 "거르기도 추가") 지점 = '위키 문서' 표 '대상 지점' 칸(가산점·역삼 GFC점…). 비면 모든 지점 공통. 이름은 띄어쓰기·끝 '점'을 빼고 맞춤
  function brKey(x) { return String(x || "").replace(/\s+/g, "").replace(/점$/, ""); }
  function brFits(d, b) { var bs = d.br || []; return !b || !bs.length || bs.some(function (x) { return brKey(x) === brKey(b); }); }
  function posFits(d, p) { var ps = d.pos || []; return !p || !ps.length || ps.some(function (x) { return posKey(x) === posKey(p); }); }
  var RPOS_L = { "프리랜서": "프리랜서 코치", "풀타임": "풀타임 코치", "헤드": "헤드 코치" };
  function rposL(n) { return RPOS_L[n] || n; }
  function rposList() { var o = []; HUB.p.groups.forEach(function (g) { g.items.forEach(function (it) { o.push(it); }); }); return o; }
  // (12/3 z20 단 쌤 "포지션 그리고 순서도 좀 생각해서 배치해줘") 로드맵 고르기 묶음 = 맡는 범위가 커지는 순서. 코치(프리랜서 → 풀타임 → 헤드) → 지점 총괄(GM 1개 지점 → SGM 2개 지점) → 운영실(SV 3개+ 지점 → SV 팀장 → 운영실장, 그 뒤 운영실 직무)
  // (z21 단 쌤 "스킬트리 형식은 잊어줘", "직급체계라는 느낌이 안 들게 수평적으로") 묶음 이름·선 없이 한 판. 순서만 가까운 일끼리(코치 → 지점 총괄 → 운영실)
  // (z22 단 쌤 "운영실장이 제일 뒤에 있어야 해. 두 줄로 나누고, 아랫줄을 SV SV팀장 운영지원매니저 영업기획매니저 제품팀 …") 윗줄 = 전체 + 지점, 아랫줄 = 운영실(운영실장 맨 뒤)
  var RPOS_G = [{ n: ["", "프리랜서", "풀타임", "헤드", "GM", "SGM"] }, { n: ["SV", "SV 팀장", "운영지원 매니저", "영업기획 매니저", "제품팀", "운영실장"] }];
  // (12/3 z18) 읽은 문서: 문서 화면을 열면 이 기기에 id를 남김(최대 500개, 로그인과 상관없음)
  function readIds() { try { var a = JSON.parse(store("tbw_read") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function markRead(id) { var a = readIds().filter(function (x) { return x !== id; }); a.unshift(id); store("tbw_read", JSON.stringify(a.slice(0, 500))); }
  var PDL = {};   // (z21) 포지션 문서 id → 목적 첫 문장(이 창에서만 기억)
  function purposeLine(md) {   // 서버 philLine_과 같은 규칙: 첫 콜아웃의 첫 문장, 각주·서식 지움, 140자
    var m = /<callout[^>]*>([\s\S]*?)<\/callout>/.exec(String(md || "")); if (!m) return "";
    var t = m[1].replace(/<[^>]+>/g, "").replace(/\*\*|\*|`/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\\?\[\d{1,3}\\?\]/g, "").replace(/\\([\[\]()*_`~#>.+!-])/g, "$1").replace(/\s+/g, " ").trim(), s = /^(.+?[.!?])(\s|$)/.exec(t);
    return (s ? s[1] : t).slice(0, 140);
  }
  var CK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function viewMap() {
    setMode("page"); q.value = ""; title("구성원 로드맵");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    var staff = isStaff(), E = null, M0 = S.map || {}, guard = null, RD = {};
    var RB = null, RBO = false;   // (z26 단 쌤 "전체로 설정돼 있을 시 지점 선택 → 이 아니라 전체 →") null = 아직 안 고름('지점 선택'), "" = 전체를 고름('전체')   // (z24 단 쌤 "로드맵에 지점을 선택할 수 있는 버튼도") 고른 지점·지점 판 열림. 포지션처럼 기기에 기억하지 않음
    var RP = "";   // (z18) 고른 포지션. "" = 전체. (z21 단 쌤 "포지션 기본값은 전체로") 들어올 때마다 전체, 기기에 기억하지 않음
    var RPO = false;   // (z20) 포지션 고르기 펼침
    // (12/7 단 쌤) 모든 문서와 같은 규칙: 문서를 열었다가 뒤로 가기로 돌아오면 고른 포지션·지점 그대로, 다른 곳에서 들어오면 전체
    try { var MSV = S.back ? JSON.parse(sessionStorage.getItem("tbw_mapf") || "null") : null; if (MSV) { RP = MSV.p || ""; RB = MSV.b === undefined ? null : MSV.b; } else sessionStorage.removeItem("tbw_mapf"); } catch (e) {}
    function mapSave() { try { sessionStorage.setItem("tbw_mapf", JSON.stringify({ p: RP, b: RB })); } catch (e) {} }
    function fit(d) { return !!d && (!!E || (posFits(d, RP) && brFits(d, RB))); }   // 편집 중에는 거르지 않음(순서가 꼬이지 않게)
    function phil() {
      var all = S.docs.filter(function (d) { return d.kind === "철학" && fit(d); }).sort(mapSort), p0 = M0.phil && docById(M0.phil.id), p = p0 && fit(p0) ? p0 : all[0];
      return { main: p, line: p && M0.phil && M0.phil.id === p.id ? M0.phil.line : "", rest: all.filter(function (d) { return !p || d.id !== p.id; }) };
    }
    function head(total) {
      var meta = "문서 " + total + "개" + (M0.at ? " · 마지막 수정 " + fmtDay(M0.at) + (M0.by ? " · <b class=\"un\">" + esc(M0.by) + "</b>" : "") : "");
      return '<div class="map-top"><div>' + '<img class="map-hl" alt="TEAM BUTFIT" src="tb-logo.svg"><h1 class="rt">구성원 로드맵<span class="map-beta" aria-label="베타">beta</span></h1>' + (E ? "" : (function () { var L = phil().line; return L ? '<p class="map-hp">' + esc(L) + "</p>" : ""; })()) + (E ? '<p class="map-meta">' + meta + "</p>" : "") + "</div>" + (staff && !E ? '<button type="button" class="map-eb" data-map="edit">편집</button>' : "") + "</div>";
    }
    function philCol() {
      return "";   // (12/8 단 쌤 "철학도 빼버리자") SOP 위키에서 철학 분류를 뺌: 지도 칸 없음, 번호 1~4 = 제품·서비스·운영·조직
      var P = phil(), ds = (P.main ? [P.main] : []).concat(P.rest);
      return '<section class="map-col" id="map-철학"><h2 class="map-h"><b class="map-st">1</b>철학 <span class="n">' + ds.length + "</span></h2>" +
        (ds.length ? '<ul class="map-l">' + ds.map(function (d) { return "<li>" + mapRow(d, false, RD) + "</li>"; }).join("") + "</ul>" : '<p class="map-none">아직 문서가 없어요</p>') + "</section>";
    }
    function philBand() {
      var P = phil(); if (!P.main && !P.rest.length) return "";
      // (z22 단 쌤 "01 철학을 맨 왼쪽에 배치하고, 팀버핏 로고를 가운데 두고 팀버핏은 50분··· 이거는 가운데에 그대로 배치")
      return '<div class="map-ph"><span class="map-lb"><b class="map-st">1</b>철학</span>' + (P.main ? '<a class="map-pt' + (RD[P.main.id] ? " rd" : "") + '" href="#/d/' + P.main.id + '">' + (RD[P.main.id] ? '<span class="map-ck" role="img" aria-label="읽음">' + CK_SVG + "</span>" : "") + esc(P.main.title) + "</a>" : "") +
        (P.rest.length ? '<p class="map-po">' + P.rest.map(function (d) { return '<a href="#/d/' + d.id + '"' + (RD[d.id] ? ' class="rd"' : "") + ">" + (RD[d.id] ? '<span class="map-ck" role="img" aria-label="읽음">' + CK_SVG + "</span>" : "") + esc(d.title) + "</a>"; }).join(" · ") + "</p>" : "") + "</div>";
    }
    // ── 보기
    function colView(kind) {
      var Mk = mapFit(mapBuild(kind)), n = Mk.blocks.reduce(function (s, b) { return s + b.docs.length; }, 0), hasSub = Mk.blocks.length > 1, more = n > MAP_LIM, h = "";
      h += '<section class="map-col" id="map-' + kind + '"><h2 class="map-h"><b class="map-st">' + (MAP_KINDS.indexOf(kind) + 1) + "</b>" + esc(kind) + ' <span class="n">' + n + "</span></h2>";
      if (kind === "조직") h += '<ul class="map-l map-hubs"><li><a href="#/p/">포지션 <span class="n">11</span></a></li><li><a href="#/b/">지점 <span class="n">11</span></a></li></ul>';
      Mk.blocks.forEach(function (b, bi) {
        var ids = b.docs, lim = more ? (bi === 0 ? (hasSub ? 5 : 15) : 3) : ids.length;
        if (bi > 0 && (ids.length || !RP)) h += '<h3 class="map-sub">' + esc(b.name) + "</h3>";   // (z18) 거른 뒤 빈 소제목은 숨김
        if (ids.length) h += '<ul class="map-l">' + ids.slice(0, lim).map(function (id) { return "<li>" + mapRow(docById(id), false, RD) + "</li>"; }).join("") + "</ul>";
      });
      if (!n && (RP || RB)) h += '<p class="map-none">' + (RP && RB ? "고른 포지션·지점에" : RB ? "이 지점에" : "이 포지션에") + ' 맞는 문서가 아직 없어요</p>';
      else if (!n) h += '<p class="map-none">아직 문서가 없어요' + (canWrite() ? ' · <a href="#/new" data-newk="' + kind + '">글쓰기</a>' : "") + "</p>";
      if (more) h += '<a class="map-all" href="' + hubHref(kind) + '">모두 보기 ' + n + " →</a>";
      return h + "</section>";
    }
    // ── 편집
    function mapFit(Mk) { if (RP || RB) Mk.blocks.forEach(function (b) { b.docs = b.docs.filter(function (id) { return fit(docById(id)); }); }); return Mk; }
    // (z20 단 쌤 "전체는 TB 로고로", "화살표 같은 걸로 쭉 펼쳐서 포지션 고를 수 있게") 접힌 단추 하나(지금 고른 것 + ⌄) → 누르면 아래로 펼쳐져 묶음별 배지. 고르면 접힘
    function posPick() {
      var byN = {}; rposList().forEach(function (x) { byN[x.n] = x; });
      function bt(n, l, src) { return '<button type="button" class="mp-b" data-rpos="' + esc(n) + '" aria-pressed="' + (n === RP) + '"><img alt="" src="' + src + '"><span>' + esc(l) + "</span></button>"; }
      var cur = RP && byN[RP] ? { l: rposL(RP), src: "b-" + byN[RP].b + ".svg" } : { l: "전체", src: "tb-logo.svg" };
      // (z22 단 쌤 "포지션 선택 이 기본값이고, 포지션 선택 버튼을 누르면 애니메이션과 함께 창이 열리면서 포지션 선택 가능") 안 골랐을 땐 단추에 '포지션 선택'만
      var CV = '<svg class="mp-cv" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>', bph = RB ? BR_PHOTO[RB] : "";
      var h = '<div class="map-pos' + (RPO || RBO ? " on" : "") + '"><div class="mp-ts"><button type="button" class="mp-t" data-rpo aria-expanded="' + RPO + '" aria-controls="mp-p">' + (RP ? '<span class="mp-tl">포지션</span><img alt="" src="' + cur.src + '"><b>' + esc(cur.l) + "</b>" : "<b>포지션 선택</b>") + CV + "</button>" +
        '<button type="button" class="mp-t" data-rbo aria-expanded="' + RBO + '" aria-controls="mb-p">' + (RB ? '<span class="mp-tl">지점</span>' + (bph ? '<img class="mb-tp" alt="" src="' + bph + '">' : "") + "<b>" + esc(brName(RB)) + "</b>" : RB === "" ? "<b>전체</b>" : "<b>지점 선택</b>") + CV + "</button></div>";
      if (RBO) {
        // (z24) 지점 판: 전체 + 지점 11곳, 포지션 판과 같은 6개 × 두 줄. 지점 사진은 둥근 네모로 잘라 보임(상도는 사진 없음 → 회색 칸)
        var bn = [""].concat(HUB.b.groups[0].items.map(function (x) { return x.n; }));
        h += '<div id="mb-p" class="mp-p mp-flat" role="group" aria-label="지점 고르기">' + [bn.slice(0, 6), bn.slice(6)].map(function (row) {
          return '<div class="mp-r">' + row.map(function (n) { var ph = BR_PHOTO[n];
            return '<button type="button" class="mp-b mb-b" data-rbs="' + esc(n) + '" aria-pressed="' + (n === RB) + '">' + (n === "" ? '<img alt="" src="tb-logo.svg">' : ph ? '<img class="mb-ph" alt="" src="' + ph + '">' : '<i class="mb-ph"></i>') + "<span>" + esc(n === "" ? "전체" : brName(n)) + "</span></button>"; }).join("") + "</div>";
        }).join("") + "</div>";
      }
      if (RPO) {
        // (z21) 펼치면 '전체' + 포지션 배지를 한 판에 고르게(줄 바꿈만, 위아래 순위·선 없음)
        h += '<div id="mp-p" class="mp-p mp-flat" role="group" aria-label="포지션 고르기">' + RPOS_G.map(function (g) {
          return '<div class="mp-r">' + g.n.map(function (n) { return n === "" ? bt("", "전체", "tb-logo.svg") : byN[n] ? bt(n, rposL(n), "b-" + byN[n].b + ".svg") : ""; }).join("") + "</div>";
        }).join("") + "</div>";
      }

      return h + "</div>";

    }
    // (z21 단 쌤 "철학이 있는 칸에 포지션 설명 같은 걸 넣어주자", "철학은 한 칸 아래로") 고른 포지션 = 배지 + 이름 + 포지션 문서 목적 첫 문장(철학 줄과 같은 방식) + 포지션 문서로 가기
    // (z24) 문서 목적 첫 문장 한 줄(포지션·지점 카드 공용). 둘이 한 화면에 있어도 각자 찾아 채우게 id 대신 data-id로
    function pdLine(d, none) {
      if (!d) return '<p class="map-pd ld">' + none + "</p>";
      var line = PDL[d.id];
      if (line === undefined) fetchDoc(d.id).then(function (j) { PDL[d.id] = purposeLine(j.md); main.querySelectorAll('.map-pd[data-id="' + d.id + '"]').forEach(function (el) { if (PDL[d.id]) el.textContent = PDL[d.id]; else el.hidden = true; el.classList.remove("ld"); }); }, function () { PDL[d.id] = ""; main.querySelectorAll('.map-pd[data-id="' + d.id + '"]').forEach(function (el) { el.hidden = true; }); });
      return '<p class="map-pd' + (line === undefined ? " ld" : "") + '" data-id="' + d.id + '"' + (line === "" ? " hidden" : "") + ">" + (line ? esc(line) : line === undefined ? "불러오는 중…" : "") + "</p>";
    }
    // (z24) 고른 지점 = 지점 사진 + 'OO점' + 지점 문서 목적 첫 문장 + 지점 문서로 가기(지점 문서가 없어도 지점 쪽은 있음)
    function brCard() {
      var ph = BR_PHOTO[RB], d = docByTitle(brName(RB)) || docByTitle(RB + " 지점") || docByTitle(RB + "점") || docByTitle(RB), u = "#/b/" + encodeURIComponent(RB);
      return '<div class="map-pc">' + (ph ? '<img class="mb-cp" alt="" src="' + ph + '">' : '<i class="mb-cp"></i>') + '<div class="map-pci"><p class="map-pnw"><a class="map-pn" href="' + u + '">' + esc(brName(RB)) + "</a></p>" + '<a class="map-pm" href="' + u + '">지점 문서 보기 →</a></div></div>';
    }
    function pickCards() { return RB && !RP ? brCard() : posCard(); }
    function posCard() {
      // (z22 단 쌤 "처음 페이지 진입 시, 포지션 미선택 시 팀버핏 로드맵 안내문구가 빈 칸에 뜨도록")
      if (!RP) return '<div class="map-pc map-pg"><p class="map-pd">내 포지션·지점을 고르면 그에 맞는 문서만 보여요. 처음이라면 1 제품부터 차례로 읽어 보세요.</p></div>';
      var it = rposList().filter(function (x) { return x.n === RP; })[0], d = docByTitle(RP), line = d ? PDL[d.id] : null;
      var desc = pdLine(d, "아직 포지션 문서가 없어요" + (canWrite() ? ' · <a href="#/new/' + encodeURIComponent(RP) + '">글쓰기</a>' : ""));
      return '<div class="map-pc">' + (it ? '<img alt="" src="b-' + it.b + '.svg">' : "") + '<div class="map-pci"><p class="map-pnw"><a class="map-pn" href="#/p/' + encodeURIComponent(RP) + '">' + esc(rposL(RP)) + "</a>" + (RB ? '<span class="map-pdt"> · </span><a class="map-pn" href="#/b/' + encodeURIComponent(RB) + '">' + esc(brName(RB)) + "</a>" : "") + "</p>" + desc + (d ? '<a class="map-pm" href="#/p/' + encodeURIComponent(RP) + '">포지션 문서 보기 →</a>' : "") + "</div></div>";
    }
    // (z18) 읽기 순서 = 1 철학(대표 → 나머지) → 2 제품 … 5 조직, 묶음 안은 위에서부터. 지도에서 뺀 문서는 빼고 셈
    function readOrder() {
      var P = phil(), out = [];
      [P.main].concat(P.rest).forEach(function (d) { if (d && !d.moff) out.push(d.id); });
      MAP_KINDS.forEach(function (k) { mapFit(mapBuild(k)).blocks.forEach(function (b) { b.docs.forEach(function (id) { out.push(id); }); }); });
      return out;
    }
    function progLine() {
      var ids = readOrder(); if (!ids.length) return "";
      var n = ids.filter(function (id) { return RD[id]; }).length, nx = ids.filter(function (id) { return !RD[id]; })[0];
      return '<p class="map-prog"><span>읽은 문서 <b>' + n + "</b> / " + ids.length + "</span>" + (nx ? '<a class="map-nx" href="#/d/' + nx + '">다음 읽을 문서 →</a>' : '<span class="map-done">모두 읽었어요</span>') + "</p>";
    }
    function rowEd(M, bi, di, id) {
      var d = docById(id), b = M.blocks[bi], first = bi === 0 && di === 0, last = bi === M.blocks.length - 1 && di === b.docs.length - 1;
      return '<li class="map-er" data-k="' + M.kind + '" data-id="' + id + '" draggable="true"><span class="map-dh" aria-hidden="true">⠿</span><span class="map-et">' + mapRow(d) + '</span><span class="map-ea"><button type="button" data-map="up" data-k="' + M.kind + '" data-b="' + bi + '" data-d="' + di + '" aria-label="위로"' + (first ? " disabled" : "") + '>↑</button><button type="button" data-map="dn" data-k="' + M.kind + '" data-b="' + bi + '" data-d="' + di + '" aria-label="아래로"' + (last ? " disabled" : "") + '>↓</button><button type="button" class="map-x" data-map="off" data-k="' + M.kind + '" data-id="' + id + '">빼기</button></span></li>';
    }
    function colEdit(kind) {
      var M = E[kind], h = '<section class="map-col" id="map-' + kind + '"><h2 class="map-h">' + esc(kind) + "</h2>";
      M.blocks.forEach(function (b, bi) {
        if (bi > 0) h += '<div class="map-sh"><input class="map-si" value="' + esc(b.name) + '" maxlength="40" data-map="ren" data-k="' + kind + '" data-b="' + bi + '" aria-label="소제목 이름"><span class="map-ea"><button type="button" data-map="sup" data-k="' + kind + '" data-b="' + bi + '" aria-label="소제목 위로"' + (bi === 1 ? " disabled" : "") + '>↑</button><button type="button" data-map="sdn" data-k="' + kind + '" data-b="' + bi + '" aria-label="소제목 아래로"' + (bi === M.blocks.length - 1 ? " disabled" : "") + '>↓</button><button type="button" data-map="sdel" data-k="' + kind + '" data-b="' + bi + '" aria-label="소제목 지우기">✕</button></span></div>';
        h += '<ul class="map-l map-el">' + b.docs.map(function (id, di) { return rowEd(M, bi, di, id); }).join("") + "</ul>";
      });
      h += '<div class="map-add" data-k="' + kind + '"><button type="button" class="map-ab" data-map="sadd" data-k="' + kind + '">+ 소제목</button></div>';
      if (M.off.length) h += '<p class="map-sub">지도에서 뺀 문서</p><ul class="map-l map-el map-offl">' + M.off.map(function (id) { return '<li class="map-er off"><span class="map-et">' + mapRow(docById(id)) + '</span><span class="map-ea"><button type="button" class="map-x" data-map="on" data-k="' + kind + '" data-id="' + id + '">넣기</button></span></li>'; }).join("") + "</ul>";
      return h + "</section>";
    }
    function dirtyN() { return E ? mapDiff(E).length + E._ren : 0; }
    function draw() {
      RD = {}; if (!E) readIds().forEach(function (id) { RD[id] = 1; });
      var pr = main.querySelector(".map-pos"), psl = pr ? pr.scrollLeft : 0;
      var y = window.scrollY, total = S.docs.filter(function (d) { return (MAP_KINDS.indexOf(d.kind) >= 0 || d.kind === "철학") && !d.moff && fit(d); }).length;   // 철학 문서도 지도에 보이므로 셈에 넣음
      // (z23 단 쌤 "1~5까지 잘 배치해") 보기에서는 철학도 2~5와 같은 칸(단계 제목 + 문서 목록)으로 맨 앞에. PC는 한 줄 5칸
      var cols = (E ? "" : philCol()) + MAP_KINDS.map(function (k) { return E ? colEdit(k) : colView(k); }).join("");
      main.innerHTML = '<div class="map' + (E ? " editing" : "") + '">' + head(total) + (E ? "" : '<div class="map-pb">' + posPick() + pickCards() + "</div>") + (E ? philBand() : "") +
        (E ? "" : '<nav class="map-q" aria-label="묶음 바로가기">' + MAP_KINDS.map(function (k) { return '<a href="#" data-q="' + k + '">' + k + "</a>"; }).join("") + "</nav>") +
        '<div class="map-grid">' + cols + "</div>" +
        (M0.at ? '<p class="map-foot">지도 마지막 수정 ' + fmtDay(M0.at) + " " + hmOf(M0.at) + (M0.by ? ' · <b class="un">' + esc(M0.by) + "</b>" : "") + (staff ? ' · <a href="#/h/map">역사</a>' : "") + "</p>" : "") + "</div>" +
        (E ? '<div class="map-bar" role="toolbar" aria-label="지도 편집"><span class="map-bn">지도 편집 중 · 바뀐 곳 <b class="nn">' + dirtyN() + '</b></span><button type="button" class="btn ghost" data-map="cancel">취소</button><button type="button" class="btn map-sv" data-map="save">저장</button></div>' : "");
      window.scrollTo(0, y);
      var pr2 = main.querySelector(".map-pos"); if (pr2) pr2.scrollLeft = psl;
    }
    function find(kind, bi, di) { return E[kind].blocks[bi].docs; }
    function moveDoc(kind, id, tb, ti) {   // id를 같은 묶음 안 tb번째 블록 ti번째 자리로
      var M = E[kind];
      M.blocks.forEach(function (b) { var i = b.docs.indexOf(id); if (i >= 0) { b.docs.splice(i, 1); if (b === M.blocks[tb] && i < ti) ti--; } });
      M.off = M.off.filter(function (x) { return x !== id; });
      M.blocks[tb].docs.splice(Math.max(0, ti), 0, id);
    }
    function exitEdit() { E = null; if (S.editing === guard) S.editing = null; guard = null; draw(); }
    function save() {
      var items = mapDiff(E); if (!items.length && !E._ren) { exitEdit(); return; }
      var sv = document.querySelector(".map-sv"); if (sv) { sv.disabled = true; sv.textContent = "저장 중…"; }
      var cnt = {}; items.forEach(function (it) { var k = docById(it.id).kind; cnt[k] = (cnt[k] || 0) + 1; });
      var sum = "로드맵: " + Object.keys(cnt).map(function (k) { return k + " " + cnt[k] + "곳"; }).join(" · ") + " 바꿈";
      api("mapsave", { ver: M0.at || "", items: items, sum: sum }).then(function (r) {
        items.forEach(function (it) { var d = docById(it.id); if (!d) return; if (it.off) { d.moff = true; return; } d.order = it.ord; d.msub = it.sub; d.moff = false; });
        S.map = M0 = Object.assign({}, M0, { at: r.at, by: r.by }); toast("로드맵을 저장했어요"); exitEdit(); loadList();
      }, function (err) {
        if (sv) { sv.disabled = false; sv.textContent = "저장"; }
        if (err && err.kind === "conflict") askBar("다른 분이 먼저 고쳤어요. 새로 불러올까요?", [{ l: "새로 불러오기", v: 1, go: 1 }, { l: "계속 고치기", v: 0, esc: 1 }]).then(function (v) { if (v) loadList().then(function () { M0 = S.map || {}; exitEdit(); }); });
        else toast("저장하지 못했어요: " + (err && err.message || ""));
      });
    }
    main.onclick = function (e) {
      var q0 = e.target.closest("[data-q]"); if (q0 && !E) { e.preventDefault(); var t = $("map-" + q0.getAttribute("data-q")); if (t) t.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" }); return; }
      var bo = e.target.closest("[data-rbo]"); if (bo && !E) { RBO = !RBO; RPO = false; draw(); var fo = main.querySelector("[data-rbo]"); if (fo) try { fo.focus({ preventScroll: true }); } catch (x) {} return; }   // (z24) 지점 판 펼치기·접기
      var bs = e.target.closest("[data-rbs]"); if (bs && !E) { RB = bs.getAttribute("data-rbs"); RBO = false; mapSave(); draw(); var fs = main.querySelector("[data-rbo]"); if (fs) try { fs.focus({ preventScroll: true }); } catch (x) {} return; }   // (z24) 지점 고르기 → 접힘
      var ro = e.target.closest("[data-rpo]"); if (ro && !E) { RPO = !RPO; RBO = false; draw(); var ft = main.querySelector("[data-rpo]"); if (ft) try { ft.focus({ preventScroll: true }); } catch (x) {} return; }   // (z20) 펼치기·접기
      var rp = e.target.closest("[data-rpos]"); if (rp && !E) { RP = rp.getAttribute("data-rpos"); RPO = false; mapSave(); draw(); var fb = main.querySelector("[data-rpo]"); if (fb) try { fb.focus({ preventScroll: true }); } catch (x) {} return; }   // (z18) 포지션 고르기 → (z20) 고르면 접힘
      var nk = e.target.closest("[data-newk]"); if (nk) S.pendKind = nk.getAttribute("data-newk");
      var b = e.target.closest("[data-map]"); if (!b) return; var a = b.getAttribute("data-map"), k = b.getAttribute("data-k"), bi = +b.getAttribute("data-b"), di = +b.getAttribute("data-d"), id = b.getAttribute("data-id");
      if (a === "edit") {
        E = {}; E._ren = 0; MAP_KINDS.forEach(function (kk) { E[kk] = mapBuild(kk); });
        guard = { dirty: function () { return !!E && dirtyN() > 0; }, flush: function () {}, msg: "바꾼 것을 버릴까요?", leave: "버리기", top: 1 }; S.editing = guard; draw(); return;
      }
      if (!E) return;
      var M = E[k];
      if (a === "up" || a === "dn") {
        var bl = M.blocks[bi], ids = bl.docs, id0 = ids[di];
        if (a === "up") { if (di > 0) { ids.splice(di, 1); ids.splice(di - 1, 0, id0); } else if (bi > 0) { ids.splice(di, 1); M.blocks[bi - 1].docs.push(id0); } }
        else { if (di < ids.length - 1) { ids.splice(di, 1); ids.splice(di + 1, 0, id0); } else if (bi < M.blocks.length - 1) { ids.splice(di, 1); M.blocks[bi + 1].docs.unshift(id0); } }
        draw();
      } else if (a === "off") { M.blocks.forEach(function (bl) { var i = bl.docs.indexOf(id); if (i >= 0) bl.docs.splice(i, 1); }); M.off.push(id); draw(); }
      else if (a === "on") { M.off = M.off.filter(function (x) { return x !== id; }); M.blocks[0].docs.push(id); draw(); }
      else if (a === "sup" && bi > 1) { var s1 = M.blocks.splice(bi, 1)[0]; M.blocks.splice(bi - 1, 0, s1); draw(); }
      else if (a === "sdn" && bi < M.blocks.length - 1) { var s2 = M.blocks.splice(bi, 1)[0]; M.blocks.splice(bi + 1, 0, s2); draw(); }
      else if (a === "sdel") { var s3 = M.blocks.splice(bi, 1)[0]; s3.docs.forEach(function (x) { M.blocks[0].docs.push(x); }); draw(); }
      else if (a === "sadd") {
        var box = b.parentNode; box.innerHTML = '<input class="map-si" maxlength="40" placeholder="소제목 이름" aria-label="새 소제목 이름">'; var inp = box.querySelector("input"); inp.focus();
        inp.onkeydown = function (ev) { if (ev.key === "Enter") { ev.preventDefault(); var nm = inp.value.trim(); if (nm) { M.blocks.push({ name: nm, docs: [] }); } draw(); } else if (ev.key === "Escape") draw(); };
        inp.onblur = function () { var nm = inp.value.trim(); if (nm) M.blocks.push({ name: nm, docs: [] }); draw(); };
      }
      else if (a === "cancel") { if (dirtyN() > 0) askBar("바꾼 것을 버릴까요?", [{ l: "버리기", v: 1, go: 1 }, { l: "계속 고치기", v: 0, esc: 1 }]).then(function (v) { if (v) exitEdit(); }); else exitEdit(); }
      else if (a === "save") save();
    };
    main.onchange = function (e) {
      var i = e.target.closest("[data-map='ren']"); if (!i || !E) return; var M = E[i.getAttribute("data-k")], b = M.blocks[+i.getAttribute("data-b")], nm = i.value.trim();
      if (!nm) { i.value = b.name; return; } if (nm !== b.name) { b.name = nm; E._ren = (E._ren || 0); draw(); }
    };
    // PC 끌기: 같은 묶음 안에서만(다른 묶음으로는 놓이지 않음)
    var drag = null;
    main.ondragstart = function (e) { var li = e.target.closest && e.target.closest(".map-er[data-id]"); if (!li || !E) return; drag = { k: li.getAttribute("data-k"), id: li.getAttribute("data-id") }; try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", drag.id); } catch (x) {} li.classList.add("dragging"); };
    main.ondragover = function (e) {
      if (!drag) return; var li = e.target.closest && e.target.closest(".map-er[data-id]"); [].forEach.call(main.querySelectorAll(".drop-b,.drop-a"), function (x) { x.classList.remove("drop-b", "drop-a"); });
      if (!li) return; e.preventDefault(); var r = li.getBoundingClientRect(); li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-b" : "drop-a");
    };
    main.ondrop = function (e) {
      if (!drag) return; var li = e.target.closest && e.target.closest(".map-er[data-id]"); if (!li) return; e.preventDefault();
      if (li.getAttribute("data-k") !== drag.k) { toast("분류는 문서 설정에서 바꿔요"); drag = null; draw(); return; }
      var M = E[drag.k], tid = li.getAttribute("data-id"), r = li.getBoundingClientRect(), after = e.clientY >= r.top + r.height / 2, tb = 0, ti = 0;
      M.blocks.forEach(function (b, bi) { var i = b.docs.indexOf(tid); if (i >= 0) { tb = bi; ti = i; } });
      if (tid !== drag.id) moveDoc(drag.k, drag.id, tb, ti + (after ? 1 : 0)); drag = null; draw();
    };
    main.ondragend = function () { drag = null; [].forEach.call(main.querySelectorAll(".dragging,.drop-b,.drop-a"), function (x) { x.classList.remove("dragging", "drop-b", "drop-a"); }); };
    draw();
  }
  // 내 글(12/2 x): 내가 쓴 글 · 편집한 글 · 임시 저장된 글
  var MY_TABS = [["made", "내가 쓴 글"], ["edited", "편집한 글"], ["draft", "임시 저장된 글"]];
  document.addEventListener("click", function (e) {   // 임시 저장 문서 화면의 [SOP로 올리기](H8): 같은 올리기 층
    var b = e.target.closest("[data-pubdoc]"); if (!b) return;
    var id = b.getAttribute("data-pubdoc"), d = docById(id); if (!d) return;
    pubLayer({ co: true, name: d.title, kind: d.kind || "", grade: d.grade || "1", onGo: function (v, say) {
      say("SOP로 올리는 중…");
      return api("save", { id: id, props: { kind: v.kind, grade: v.grade, status: "SOP" } }).then(function () { delete S.docCache[id]; return loadList(); }).then(function () { S.myAt = 0; toast("SOP로 올렸어요"); route(); }, function (err) { say("올리지 못했어요: " + (err && err.message || ""), true); throw err; });
    } });
  });
  function viewMy(tab) {
    setMode("page"); q.value = ""; title("내 글");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    if (!S.user) { main.innerHTML = note("로그인한 뒤에 볼 수 있어요.", "bad"); return; }
    if (!/^(made|edited|draft)$/.test(tab)) tab = "made";
    function dev() {   // 이 기기에만 있는 글(아직 만들지 않은 새 글)
      var o = []; try { var r = JSON.parse(store(NEW_KEY) || "null"); if (r && r.b) o.push(r); } catch (e) {} return o;
    }
    function draw(M) {
      var L = M ? M[tab] : null, dv = tab === "draft" ? dev() : [];
      var tabs = '<nav class="mytabs" role="tablist" aria-label="내 글">' + MY_TABS.map(function (t) { var n = M && M[t[0]].length; return '<a role="tab" href="#/my/' + t[0] + '" aria-selected="' + (t[0] === tab) + '"' + (t[0] === tab ? ' class="on"' : "") + ">" + t[1] + (n ? "<small>" + n + "</small>" : "") + "</a>"; }).join("") + "</nav>";
      var rows = "";
      if (dv.length) rows += '<p class="my-sub">이 기기에만 있는 글</p><ol class="pl my-l">' + dv.map(function (r, i) { return '<li><a href="#/new"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(r.t || "제목 없음") + '</span><span class="k">자동 저장 ' + hmOf(r.at) + "</span></a></li>"; }).join("") + "</ol>";
      if (!M) rows += note("불러오는 중…");
      else if (L.length) rows += (dv.length ? '<p class="my-sub">위키에 있는 글</p>' : "") + '<ol class="pl my-l" data-pgk="my:' + tab + '">' + L.map(function (d, i) {
        var dt = fmtDate(d.t), href = tab === "draft" ? "#/w/" + d.id : "#/d/" + d.id, st = tab === "made" && d.status === "임시 저장" ? ' <span class="draft">· 임시 저장</span>' : "";
        return '<li><a href="' + href + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(d.title || "제목 없음") + st + '</span><span class="k">' + esc((d.kind ? d.kind + " · " : "") + dt) + "</span></a></li>";
      }).join("") + "</ol>";
      else if (!dv.length) rows += tab === "draft" ? '<p class="state">임시 저장한 글이 없어요. <a href="#/new">글쓰기</a></p>' : note(tab === "made" ? "아직 쓴 글이 없어요." : "아직 편집한 글이 없어요.");
      main.innerHTML = '<h1 class="rt">내 글</h1>' + tabs + rows + '<p class="dim my-foot">웹에서 만들고 고친 것만 보여요.</p>'; pgScan();
    }
    draw(S.my || null);
    loadMy(true).then(function (M) { if (location.hash.indexOf("#/my") === 0) draw(M || { made: [], edited: [], draft: [] }); });
  }
  function checkArchive() {
    if (!S.user || S.user.level < 2) return Promise.resolve(null);
    if (S.arch) return Promise.resolve(S.arch);
    return api("archived").then(function (j) { S.arch = { can: !!j.canArchive, docs: j.docs || [] }; setTimeout(function () { S.arch = null; }, 60000); return S.arch; });
  }
  function archiveDoc(id, restore, btn) {
    var t0 = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = restore ? "되살리는 중…" : "보관하는 중…"; }
    api("archive", { id: id, restore: !!restore }).then(function () {
      S.arch = null; delete S.docCache[id]; toast(restore ? "되살렸어요(임시 저장)" : "보관했어요");
      return loadList().then(function () { go(restore ? "#/d/" + id : "#/archive"); });
    }).catch(function (e) { if (btn) { btn.disabled = false; btn.textContent = t0; } toast(e.kind === "no_option" ? "상태에 '보관됨'을 먼저 추가해 주세요" : e.message); });
  }
  function viewArchive() {
    setMode("page"); q.value = ""; title("보관 처리된 문서");
    if (!S.ready) { main.innerHTML = note("불러오는 중…"); return; }
    if (!S.user || S.user.level < 2) { viewHome(); return; }
    main.innerHTML = '<h1 class="rt">보관 처리된 문서</h1>' + note("불러오는 중…");
    S.arch = null;
    checkArchive().then(function (a) {
      main.innerHTML = '<h1 class="rt">보관 처리된 문서 <span class="cnt">' + a.docs.length + "건</span></h1>" + '<p class="rt-sub">SOP에서 내린 문서를 모두 모아 둔 곳이에요. 편집 권한이 있으면 되살릴 수 있어요.</p>' +
        (!a.can ? note("상태에 '보관됨'을 먼저 추가해 주세요. Notion 위키 문서 표의 '상태' 칸에서 선택지를 더하면 돼요.") : "") +
        (a.docs.length ? '<ol class="pl" data-pgk="arch">' + a.docs.map(function (d, i) {
          return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(d.title || "제목 없음") + '</span></a><button type="button" class="btn ghost sm" data-restore="' + d.id + '">되살리기</button></li>';
        }).join("") + "</ol>" : a.can ? note("보관 처리된 문서가 없어요") : ""); pgScan();
      main.onclick = function (e) { var b = e.target.closest("[data-restore]"); if (b && !b.disabled) archiveDoc(b.getAttribute("data-restore"), true, b); };
    }).catch(function (e) { main.innerHTML = note(e.message, "bad"); });
  }

  // ── 로그인 ─────────────────────────────────────────────────────
  var ub = $("user"), panel = $("login");
  // 머리줄 원 안: 구글 사진 > 이름 한 글자 > 사람 아이콘. 사진이 안 열리면 글자로
  function uInner(pic, n) {
    var i = ini(n);
    return pic ? '<img alt="" src="' + esc(pic) + '" referrerpolicy="no-referrer" onerror="var b=this.parentNode;b.classList.remove(\'pic\');' + (i ? 'b.classList.add(\'ini\');b.textContent=\'' + esc(i) + '\'' : 'this.remove()') + '">' : i ? '<span class="ui">' + esc(i) + "</span>" : USER_SVG;
  }
  // (12/2) 구글 사진은 로그인할 때만 저장됨 → 사진 기능 전에 로그인한 기기는 사진이 비어 있음. 7일에 한 번 구글 자동 로그인(One Tap)으로 조용히 다시 받아 옴
  var pendOpen = false;
  function picRefresh() {
    if (!S.cfg || !S.cfg.clientId || inApp()) return;
    var last = Number(store("tbw_pt") || 0); if (Date.now() - last < 7 * 864e5) return;
    store("tbw_pt", String(Date.now()));
    gsi().then(function () {
      google.accounts.id.initialize({ client_id: S.cfg.clientId, auto_select: true, cancel_on_tap_outside: true, use_fedcm_for_prompt: true, callback: function (r) {
        api("login", { idToken: r.credential }).then(function (j) { if (!j || !j.t) return; S.t = j.t; store("tbw_t", j.t); if (j.user) { S.user = j.user; drawUser(); favSync(); } }).catch(function () {});
      } });
      google.accounts.id.prompt();
    }).catch(function () {});
  }
  function drawUser() {
    drawNav();
    if (S.ready && S.menuPre) { S.menuPre = false; var mm = $("menu"); if (mm && !mm.hidden && !mm.classList.contains("rep")) drawMenu(); }   // (12/3 z16) 열어 둔 메뉴의 '확인 중…'을 실제 정보로 바꿈
    // 로그인하면 이름 대신 사람 모양 아이콘(단 쌤 12/1). 이름은 마우스를 올리면 보임
    if (S.user) {
      var nm = S.user.name || S.user.email.split("@")[0];
      ub.innerHTML = uInner(S.user.pic, S.user.name);
      ub.title = nm; ub.setAttribute("aria-label", nm + " (로그인됨)");
    } else if (S.t && !S.ready) {   // (12/2 #51) 기기에 로그인 정보가 있는데 아직 확인 전: '로그인' 대신 빈 원(지난번 사진·이름이 있으면 그것)
      var u0 = null; try { u0 = JSON.parse(store("tbw_ui") || "null"); } catch (e) {}
      ub.innerHTML = u0 ? uInner(u0.pic, u0.n) : "";
      ub.title = u0 && u0.n || ""; ub.setAttribute("aria-label", "로그인 확인 중");
      ub.classList.add("in", "chk"); ub.classList.toggle("pic", !!(u0 && u0.pic)); ub.classList.toggle("ini", !!(u0 && !u0.pic && ini(u0.n))); ub.classList.toggle("wait", !u0); return;
    } else { ub.textContent = "로그인"; ub.title = ""; ub.setAttribute("aria-label", "로그인"); }
    ub.classList.remove("wait", "chk"); ub.classList.toggle("in", !!S.user); ub.classList.toggle("pic", !!(S.user && S.user.pic)); ub.classList.toggle("ini", !!(S.user && !S.user.pic && ini(S.user.name)));
    if (pendOpen && S.ready) { pendOpen = false; if (panel.hidden) openPanel(); }
    if (S.user && !S.user.pic) picRefresh();
    if (S.user) store("tbw_ui", JSON.stringify({ n: S.user.name || "", pic: S.user.pic || "" })); else if (S.ready || !S.t) store("tbw_ui", null);
  }
  function inApp() { return /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(navigator.userAgent); }
  function openPanel() {
    panel.hidden = false;
    var box = $("login-b");
    if (S.user) {
      var roleText = S.user.level >= 2 ? "버핏서울 계정 · 모든 등급 보고 고침" : "구글 계정 · 3등급 문서를 고칠 수 있어요";
      box.innerHTML = '<div class="me-h">' + av({ n: S.user.name || S.user.email, p: S.user.pic }) + "<p><b>" + esc(S.user.name || "") + crown(S.user.level >= 2) + "</b><br>" + esc(S.user.email) + '<br><span class="dim">' + roleText + "</span></p></div>" +
        (isStaff() ? '<div class="me-c" id="me-c"><span class="dim">내 기여 불러오는 중…</span></div><a class="btn" id="me-p" href="#/u/' + encodeURIComponent(S.user.uid || S.user.email.split("@")[0]) + '">내 프로필</a>' : "") +
        '<button class="btn ghost" id="out">로그아웃</button>';
      var mp = $("me-p"); if (mp) mp.onclick = function () { panel.hidden = true; };
      if (isStaff()) api("profile", { u: "me" }).then(function (P) {   // 내 기여: 웹에서 한 일만 셈. 순위표 없음
        var c = $("me-c"); if (!c) return;
        c.innerHTML = "<b>내 기여</b><span>만든 문서 " + P.stats.created + "</span><span>고친 횟수 " + P.stats.edits + "</span><span class=\"hn\" title=\"도움이 됐어요\">" + HEART_SVG + P.stats.helpful + "</span>" +
          (P.recent.length ? '<div class="me-r">' + P.recent.slice(0, 3).map(function (x) { return '<a href="#/d/' + x.id + '">' + esc(x.title) + "</a>"; }).join("") + "</div>" : "");
        c.onclick = function (e) { if (e.target.closest("a")) panel.hidden = true; };
      }).catch(function () { var c = $("me-c"); if (c) c.innerHTML = ""; });
      $("out").onclick = logout;
      return;
    }
    if (inApp()) {
      var kakao = /KAKAOTALK/i.test(navigator.userAgent);
      box.innerHTML = "<p>이 화면에서는 구글 로그인이 막혀 있어요.<br>Safari나 Chrome에서 열어 주세요.</p>" +
        (kakao ? '<a class="btn" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">다른 브라우저로 열기</a>' : "") +
        '<button class="btn ghost" id="copy">주소 복사</button>';
      $("copy").onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(location.href) : Promise.reject()).then(function () { $("copy").textContent = "복사했어요"; }).catch(function () { window.prompt("주소를 복사해 주세요", location.href); }); };
      return;
    }
    if (!S.cfg.clientId) { box.innerHTML = "<p>로그인은 준비 중이에요.</p>"; return; }
    box.innerHTML = '<p>구글 계정으로 로그인하면 3등급 문서를 고칠 수 있어요.<br>1등급(내부) 문서는 버핏서울 계정(@butfitseoul.com)으로 로그인하면 보여요.</p><div id="gbtn"></div><p class="msg" id="l-msg"></p>';
    gsi().then(function () {
      google.accounts.id.initialize({ client_id: S.cfg.clientId, callback: function (r) {
        $("l-msg").textContent = "확인하는 중…";
        api("login", { idToken: r.credential }).then(function (j) {
          S.t = j.t; store("tbw_t", j.t); S.docCache = {}; panel.hidden = true;
          return loadList().then(route);
        }).catch(function (e) { $("l-msg").className = "msg bad"; $("l-msg").textContent = e.kind === "auth" ? "로그인하지 못했어요. 잠시 뒤 다시 해 주세요." : e.message; });
      } });
      google.accounts.id.renderButton($("gbtn"), { theme: "filled_black", size: "large", shape: "pill", text: "signin_with", locale: "ko", width: Math.max(200, Math.min(400, $("gbtn").clientWidth || 280)) });
    }).catch(function () { box.innerHTML = "<p>구글 로그인 화면을 불러오지 못했어요.</p>"; });
  }
  var gsiP = null;
  function gsi() {
    return gsiP || (gsiP = new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }));
  }
  // (12/2) 원 안의 사진·글자·아이콘을 눌러도 같은 단추로(전에는 안쪽을 누르면 문서 쪽 클릭이 창을 바로 닫음). 확인 중에 누르면 확인 끝나고 열림
  ub.addEventListener("click", function () { if (ub.classList.contains("chk")) { pendOpen = true; return; } if (panel.hidden) openPanel(); else panel.hidden = true; });
  document.addEventListener("click", function (e) { if (!panel.hidden && !e.target.closest("#login") && !e.target.closest("#user")) panel.hidden = true; });

  // ── 길 찾기(주소의 # 뒤) ───────────────────────────────────────
  // 편집 중인 글이 있으면 다른 화면으로 가기 전에 묻기(글은 이미 기기에 임시 보관)
  var lastHash = location.hash;
  window.addEventListener("beforeunload", function (e) { var g = S.editing; if (g && g.dirty()) { g.flush(); e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("pagehide", function () { if (S.editing) S.editing.flush(); });
  function route() {
    var g = S.editing;
    if (g && location.hash !== lastHash) {
      if (g.dirty()) {
        g.flush();
        var target = location.hash; history.replaceState(null, "", lastHash || "#/");
        if ($("askbar")) return;
        var bt = g.save ? [{ l: "저장", v: "s", go: 1 }, { l: "버리기", v: "d" }, { l: "계속 쓰기", v: "c" }] : [{ l: "계속 쓰기", v: "c", esc: 1 }, { l: g.leave || "나가기", v: "d" }];
        askBar(g.msg || "저장 안 한 내용이 있어요", bt).then(function (v) {
          function goOn() { if (S.editing === g) S.editing = null; location.hash = target; }
          if (v === "s") g.save(goOn); else if (v === "d") { if (g.discard) g.discard(); goOn(); }
        });
        return;
      }
      S.editing = null;
    }
    var changed = lastHash !== location.hash;
    var histNav = !!(history.state && history.state.tbw);                                   // (12/2 o) 뒤로·앞으로 = 이미 찍어 둔 칸. 링크·메뉴·주소 입력 = 새 칸 → 맨 위
    if (!histNav) try { history.replaceState({ tbw: Date.now() }, ""); } catch (e) {}
    if (changed) { S.edm = null; keepPos(lastHash); S.restore = S.fwd || !histNav ? null : backPos(location.hash); }   // 뒤로·앞으로 가기면 읽던 자리·연 토글 되살림
    else S.restore = curPos();                                                              // 같은 화면 다시 그리기: 지금 자리 유지
    S.back = changed ? !S.fwd && histNav : true;   // (12/7 단 쌤) 모든 문서·로드맵 고르기: 뒤로·앞으로 가기(또는 같은 화면 다시 그리기)일 때만 되살리고, 다른 곳에서 들어오면 '전체'
    S.fwd = false;
    S.prevHash = lastHash;   // (12/3 z17) 편집 화면이 저장 뒤 돌아갈 곳
    lastHash = location.hash;
    main.onclick = main.onchange = main.ondragstart = main.ondragover = main.ondrop = main.ondragend = null;   // 지도 화면의 이벤트 정리
    document.documentElement.classList.remove("writing"); if ($("wbar")) $("wbar").remove(); if ($("pub")) $("pub").remove(); if ($("pubbk")) $("pubbk").remove();   // (12/2 x) 글쓰기 화면의 상단바 버튼·층 정리
    var h = location.hash.replace(/^#\/?/, ""), p = h.split("/");
    dd.style.display = "none";
    if (p[0] !== "d" && S.restore) { var o0 = S.restore; S.restore = null; setTimeout(function () { restorePos(o0); }, 0); }
    var hn = S.hlNext; S.hlNext = null;
    if (p[0] && p[0] !== "") dockSearch(false);
    if (p[0] === "d" && p[1]) { viewDoc(p[1], p[2] ? decodeURIComponent(p.slice(2).join("/")) : ""); if (hn && hn.id === p[1] && !p[2] && Date.now() - hn.at < 10000) hlRun(p[1], hn.term); }
    else if (p[0] === "h" && p[1]) viewHist(p[1], p[2] || "");
    else if (p[0] === "s" && p[1]) viewResults(decodeURIComponent(p.slice(1).join("/")));
    else if (p[0] === "p" || p[0] === "b") viewHub(p[0], p[1] ? decodeURIComponent(p[1]) : "");
    else if (p[0] === "k" && p[1]) { var kn = decodeURIComponent(p[1]); if (HUB[kn] && HUB[kn].kind) viewHub(kn, ""); else viewKind(kn); }
    else if (p[0] === "e" && p[1]) viewNew("", "", p[1]);   // (12/3 z17 단 쌤 "편집 기능을 사용하면 글쓰기 모드로 들어가서 변경돼야 할 거야") 문서 편집 = 글쓰기 화면
    else if (p[0] === "new") viewNew(p[1] ? decodeURIComponent(p.slice(1).join("/")) : "");
    else if (p[0] === "w" && p[1]) viewNew("", p[1]);
    else if (p[0] === "my") viewMy(p[1] || "made");
    else if (p[0] === "map") viewMap();
    else if (p[0] === "review") location.replace("#/");   // (12/3 c 되돌림) 살펴볼 문서 기능은 뺌
    else if (p[0] === "guide") viewGuide();
    else if (p[0] === "archive") viewArchive();
    else if (p[0] === "recent") location.replace("#/all");   // (12/3 z19) 최근 바뀐 문서 화면은 없앰. 옛 주소는 모든 문서로
    else if (p[0] === "all") viewAll();
    else if (p[0] === "fav") viewFav();
    else if (p[0] === "misses") viewMisses();
    else if (p[0] === "u") viewProfile(decodeURIComponent(p[1] || "me"));
    else viewHome();
    if (changed) { srOpen(false); menuOpen(false); } drawNav();
    if (p[0] === "d" && p[1]) drawCards();   // 넓은 화면 문서 옆 사이드바(좁으면 CSS로 숨김)
  }
  window.addEventListener("hashchange", route);

  // ── 편의(12/2): 위치 기억 · 링크 복사 · / 검색 · 맨 위로 · 다음에 볼 문서 · 역사 ──
  function go(h) { S.fwd = true; location.hash = h; }

  // ── 포지션·지점 허브(12/2, 단 쌤): 허브도 각 항목도 '위키 문서 하나'. 같은 이름의 위키 문서가 있으면 그 내용을, 없으면 빈 틀.
  // 이름·묶음·배지는 여기 한 곳(HUB)에서 고침. 세 번째 허브는 HUB에 하나 더 넣고 대문 카드가 자동으로 붙음
  var HUB = {
    p: { title: "포지션", parent: "", icon: "b-hub-pos.svg", groups: [
      { h: "코치", items: [{ n: "프리랜서", b: "fl" }, { n: "풀타임", b: "ft" }, { n: "헤드", b: "hd" }, { n: "GM", b: "gm", tags: ["총괄"] }, { n: "SGM", b: "sgm", tags: ["총괄"] }] },
      { h: "운영실", items: [{ n: "SV", b: "sv" }, { n: "SV 팀장", b: "svl" }, { n: "운영실장", b: "lead" }, { n: "운영지원 매니저", b: "os" }, { n: "영업기획 매니저", b: "sales" }, { n: "제품팀", b: "prod" }] }] },
    b: { title: "지점", parent: "", icon: "b-hub-branch.svg", groups: [
      { h: "지점", items: ["가산", "신도림", "광화문", "합정", "마곡", "판교", "도곡", "삼성", "역삼GFC", "마포", "상도"].map(function (n) { return { n: n }; }) }] }
  };
  KIND_CONF.forEach(function (x) { HUB[x.k] = { title: x.k, kind: x.k, icon: x.icon, home: 1, wide: x.wide, subs: x.subs }; });
  // 지점 사진(세로 3:4). 사진 파일을 사이트에 올린 뒤 여기에만 적으면 됨. 예: "가산": "br-가산.jpg"
  // (12/2 r) 지점 이름 보이는 꼴: "가산점", "역삼 GFC점"(단 쌤). 속 이름(주소·사진·사람 지점 칸)은 그대로
  function brName(n) { return (n === "역삼GFC" ? "역삼 GFC" : n) + "점"; }
  var BR_PHOTO = { "가산": "br-1.jpg", "광화문": "br-2.jpg", "도곡": "br-3.jpg", "마곡": "br-4.jpg", "마포": "br-5.jpg", "삼성": "br-6.jpg", "신도림": "br-7.jpg", "역삼GFC": "br-8.jpg", "판교": "br-9.jpg", "합정": "br-10.jpg" };   // 상도는 사진 없음(회색 카드)
  function hubHref(k) { return HUB[k].kind ? "#/k/" + encodeURIComponent(k) : "#/" + k + "/"; }
  function hubCards() {
    return '<h2 class="hub-t">TB를 이루는 것</h2><nav class="hubs" aria-label="TB를 이루는 것">' + KINDS.filter(function (k) { return HUB[k] && HUB[k].home; }).map(function (k) { return '<a href="' + hubHref(k) + '"' + (HUB[k].wide ? ' class="wide"' : "") + '><img alt="" src="' + HUB[k].icon + '"><span>' + esc(k) + "</span></a>"; }).join("") + "</nav>";
  }
  function hubItem(t, name) { var f = null; (HUB[t].groups || []).forEach(function (g) { g.items.forEach(function (it) { if (it.n === name) f = it; }); }); return f || { n: name }; }
  function docByTitle(t) { var k = norm(t), f = null; S.docs.forEach(function (d) { if (!f && norm(d.title) === k) f = d; }); return f; }
  function grayLine(t) { return '<p class="gl">' + esc(t || "아직 정리 전") + "</p>"; }
  function viewHub(t, name) {
    // (12/2 r) 지점은 카드·제목·문서 모두 "가산점"처럼 OO점(단 쌤 "가산점이 맞겠네"). 주소는 #/b/가산 그대로
    var H = HUB[t], it = name ? hubItem(t, name) : null, ttl = name ? (t === "b" ? brName(name) : name) : H.title;
    function hubDoc() { return docByTitle(ttl) || (t === "b" ? docByTitle(name + " 지점") || docByTitle(name + "점") || docByTitle(name) : null); }   // 예전 이름도 인정
    var badge = it ? (it.b ? "b-" + it.b + ".svg" : t === "b" ? BR_PHOTO[name] || "" : "") : H.icon, photo = t === "b" && !!name;
    var chain = [], k0 = name ? t : H.parent; while (k0 && HUB[k0]) { chain.unshift('<a href="' + hubHref(k0) + '">' + esc(HUB[k0].title) + "</a>"); k0 = HUB[k0].parent; }
    var crumb = chain.length ? '<p class="crumb">' + chain.join("<span>›</span>") + "<span>›</span>" + esc(ttl) + "</p>" : "";
    var tail = '<div class="hub-tail">';
    if (!name && H.kind) {
      var hubT = {}; Object.keys(HUB).forEach(function (k) { hubT[norm(HUB[k].title)] = 1; });
      // (12/2 o) 실제 문서 목록 먼저 → 있는 하위 입구(아이콘) → 아직 없는 하위 입구는 회색 한 줄로
      var subOn = [], subOff = [];
      (H.subs || []).forEach(function (x) {
        if (x.hub) { subOn.push('<li><a href="' + hubHref(x.hub) + '"><span class="t">' + esc(HUB[x.hub].title) + "</span></a></li>"); return; }
        var dx = docByTitle(x.t); hubT[norm(x.t)] = 1;
        if (dx) subOn.push('<li><a href="#/d/' + dx.id + '"><span class="t">' + esc(x.t) + "</span></a></li>");
        else subOff.push(canWrite() ? '<a href="#/new/' + encodeURIComponent(x.t) + '">' + esc(x.t) + "</a>" : esc(x.t));
      });
      var kd = S.docs.filter(function (d) { return d.kind === H.kind && !hubT[norm(d.title)]; }).sort(function (a, c) { return (a.order || 999) - (c.order || 999) || (a.title < c.title ? -1 : 1); });
      tail += (kd.length ? '<ol class="pl" data-pgk="hubk:' + esc(H.kind) + '">' + kd.map(function (d, i) { return '<li><a href="#/d/' + d.id + '"><span class="t">' + (d.icon ? esc(d.icon) + " " : "") + esc(d.title) + lock(d) + "</span></a></li>"; }).join("") + "</ol>" :
        S.ready ? '<p class="gl">아직 이 분류의 문서가 없어요' + (canWrite() ? ' · <a class="hub-new" href="#/new">글쓰기</a>' : "") + "</p>" : grayLine("불러오는 중…"));
      if (subOn.length) tail += '<ol class="pl sub-l">' + subOn.join("") + "</ol>";
    } else if (!name) {
      tail += H.groups.map(function (g) {
        if (t === "b") return '<div class="brc">' + g.items.map(function (x) { var ph = BR_PHOTO[x.n]; return '<a href="#/b/' + encodeURIComponent(x.n) + '">' + (ph ? '<img alt="" loading="lazy" src="' + ph + '">' : "") + "<span>" + esc(brName(x.n)) + "</span></a>"; }).join("") + "</div>";
        return (H.groups.length > 1 ? '<h4 class="hub-h">' + esc(g.h) + "</h4>" : "") + '<div class="bdg' + (t === "b" ? " pin" : "") + '">' + g.items.map(function (x) {
          return '<a href="#/' + t + "/" + encodeURIComponent(x.n) + '"><img alt="" loading="lazy" src="' + (x.b ? "b-" + x.b + ".svg" : H.icon) + '"><span>' + esc(x.n) + "</span></a>";
        }).join("") + "</div>";
      }).join("");
    } else {
      // (12/2 r) 허브 본문 문서: 제목이 똑같은 문서, 지점은 "OO 지점"도 인정(단 쌤 "왜 가산 지점이라고 하면 안 되는 거야")
      var tags = [name].concat(it.tags || []), self = hubDoc();
      var rel = S.docs.filter(function (d) { return (!self || d.id !== self.id) && ((d.pos || []).some(function (p) { return tags.indexOf(p) >= 0; }) || (t === "b" && (d.title.indexOf(name) >= 0 || (d.br || []).some(function (x) { return brKey(x) === brKey(name); })))); })
        .sort(function (a, b) { return (a.order || 999) - (b.order || 999) || (a.title < b.title ? -1 : 1); });
      tail += '<h4 class="hub-h">관련 문서</h4>' + (rel.length ? '<ol class="pl" data-pgk="hub' + t + ":" + esc(name) + '">' + rel.map(function (d, i) { return '<li><a href="#/d/' + d.id + '"><b class="n">' + (i + 1) + '</b><span class="t">' + esc(d.title) + lock(d) + "</span>" + (d.kind ? '<span class="k">' + esc(d.kind) + "</span>" : "") + "</a></li>"; }).join("") + "</ol>" : grayLine("아직 연결된 문서가 없어요")) +
        '<h4 class="hub-h">관련 인물</h4><div class="ppl-hub">' + (isStaff() ? grayLine("불러오는 중…") : grayLine(S.user ? "버핏서울 계정으로 로그인하면 보여요" : "로그인하면 보여요")) + "</div>";
    }
    tail += "</div>";
    function people() {
      var box = main.querySelector(".ppl-hub"); if (!box || !isStaff()) return;
      (S.people ? Promise.resolve(S.people) : api("people").then(function (j) { S.people = j.people || []; return S.people; })).then(function (list) {
        var tags = [name].concat(it.tags || []), mine = list.filter(function (u) { return (t === "b" ? u.br || [] : u.pos || []).some(function (p) { return tags.indexOf(p) >= 0; }); });
        if (main.querySelector(".ppl-hub") === box) box.innerHTML = mine.length ? mine.map(function (u) { return '<a class="pr" href="#/u/' + encodeURIComponent(u.u) + '">' + av(u) + '<span class="pn">' + esc(u.n) + "</span></a>"; }).join("") : grayLine("아직 연결된 사람이 없어요");
      }).catch(function () { box.innerHTML = grayLine("불러오지 못했어요"); });
    }
    var doc = S.ready ? hubDoc() : null;
    if (doc) { viewDoc(doc.id, "", { crumb: crumb, badge: badge, tail: tail }); var w0 = setInterval(function () { if (main.querySelector(".ppl-hub .gl") || !main.querySelector(".skel")) { clearInterval(w0); people(); } }, 200); return; }
    setMode("page"); q.value = ""; title(ttl);
    var ce = canWrite();
    // (12/2) 위키 문서가 아직 없는 허브: 제목 한 줄 → 바로 구성(하위 입구·문서 목록). 빈 개요·목적·방법과 큰 아이콘은 안 보임. 편집 권한이면 맨 아래 회색 '이 문서 내용 쓰기'
    main.innerHTML = '<article class="doc hub-only">' + crumb + '<div class="dh"><h1>' + esc(ttl) + "</h1></div>" +
      (photo && badge ? '<div class="dtop"><figure class="lead"><img alt="" src="' + badge + '"></figure></div>' : "") +
      '<div class="body">' + tail + "</div>" +
      (ce && S.ready ? '<p class="hub-write"><a href="#/new/' + encodeURIComponent(ttl) + '">' + (H.kind ? "이 분류 소개 쓰기" : "이 문서 내용 쓰기") + "</a></p>" : "") + "</article>";
    people(); pgScan();   // (z19) 허브 문서 목록 쪽 넘김
  }
  document.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest('a[href^="#"]'); if (a) S.fwd = true; }, true);
  function curPos() { var o = { y: window.scrollY, open: [] }; [].forEach.call(main.querySelectorAll("details"), function (x, i) { if (x.open) o.open.push(i); }); return o; }
  function keepPos(hh) { try { sessionStorage.setItem("tbw_pos:" + hh, JSON.stringify(curPos())); } catch (e) {} }
  function backPos(hh) { try { return JSON.parse(sessionStorage.getItem("tbw_pos:" + hh) || "null"); } catch (e) { return null; } }
  function restorePos(o) { if (!o) return; var ds = main.querySelectorAll("details"); (o.open || []).forEach(function (i) { if (ds[i]) ds[i].open = true; }); window.scrollTo(0, o.y || 0); }
  function secText(el) { var t = el.cloneNode(true); [].forEach.call(t.querySelectorAll(".hno, .cl, .sec-ed"), function (x) { x.remove(); }); return t.textContent.replace(/\s+/g, " ").trim(); }
  function jumpSec(sec) {
    var el = null; [].some.call(main.querySelectorAll(".doc .body h2, .doc .body h3, .doc .body h4, .doc .body details > summary"), function (x) { if (secText(x) === sec) { el = x; return true; } return false; });
    if (!el) return;
    for (var p = el; p && p !== main; p = p.parentNode) if (p.tagName === "DETAILS") p.open = true;
    setTimeout(function () { el.scrollIntoView({ block: "start" }); }, 0);
  }
  var CL_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>';
  function clBtn(sec, label) { return '<button type="button" class="cl" data-cl="' + esc(sec) + '" aria-label="' + label + '" title="' + label + '">' + CL_ICO + "</button>"; }
  function copyText(u) {
    function fallback() { var t = document.createElement("textarea"); t.value = u; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (x) {} t.remove(); return ok; }
    return (navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(u) : Promise.reject()).catch(function () { if (!fallback()) throw 0; });
  }
  main.addEventListener("click", function (e) {   // (12/2 q) 문장 속 '로그인' 링크 → 로그인 창
    var l = e.target.closest("[data-login]"); if (!l) return;
    e.preventDefault(); setTimeout(function () { if (panel.hidden) openPanel(); }, 0);
  });
  main.addEventListener("click", function (e) {
    var m = e.target.closest("[data-edm]"); if (!m) return;
    var on = m.getAttribute("data-edm") === "1", art = main.querySelector(".doc"); if (!art) return;
    if (on) { go("#/e/" + art.getAttribute("data-id")); return; }   // (12/3 z17 단 쌤 "편집 기능이 제대로 동작하지 않네") [편집] = 글쓰기 화면(#/e/문서id). 문서 안 문단 편집 모드는 부르지 않음(코드는 둠)
    if (!on && main.querySelector(".sed")) { toast("열린 문단을 먼저 저장하거나 취소해 주세요"); main.querySelector(".sed").scrollIntoView({ block: "start" }); return; }
    art.classList.toggle("edm", on); S.edm = on ? art.getAttribute("data-id") : null;
    if (!on) { var f0 = main.querySelector(".dset"); if (f0) f0.hidden = true; }
  });
  main.addEventListener("click", function (e) {
    var b = e.target.closest(".cl"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var art = main.querySelector(".doc"), id = art && art.getAttribute("data-id") || location.hash.split("/")[2] || "", sec = b.getAttribute("data-cl");
    copyText(location.href.split("#")[0] + "#/d/" + id + (sec ? "/" + encodeURIComponent(sec) : "")).then(function () { toast("링크가 복사되었어요"); }, function () { toast("복사하지 못했어요"); });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    var t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    e.preventDefault(); window.scrollTo(0, 0); srOpen(true); q.select();
  });
  var toTop = document.createElement("button"); toTop.type = "button"; toTop.id = "totop"; toTop.setAttribute("aria-label", "맨 위로"); toTop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
  document.body.appendChild(toTop);
  toTop.onclick = function () { window.scrollTo({ top: 0, behavior: "smooth" }); };
  function topChk() { toTop.classList.toggle("on", document.body.className !== "home" && window.scrollY > 400); }
  window.addEventListener("scroll", topChk, { passive: true }); window.addEventListener("hashchange", function () { setTimeout(topChk, 60); }); window.addEventListener("resize", topChk); topChk(); window.topChk = topChk;
  function nextDocs(d, kind, pos, k2) {
    var cur = k2 && k2.order || 0;
    var c = S.docs.filter(function (x) { return x.id !== d.id && x.status === "SOP"; }).map(function (x) {
      var sp = (x.pos || []).filter(function (p) { return pos.indexOf(p) >= 0; }).length;
      return { x: x, s: (sp ? 2 : 0) + (kind && x.kind === kind ? 1 : 0) + (sp && cur && x.order > cur ? 1 : 0) };
    }).filter(function (o) { return o.s > 0; }).sort(function (a, b) { return b.s - a.s || (a.x.order || 999) - (b.x.order || 999) || (a.x.title < b.x.title ? -1 : 1); }).slice(0, 3);
    return c.length ? '<nav class="nx" aria-label="다음에 볼 문서"><h2 class="rh">다음에 볼 문서</h2><ol class="pl">' + c.map(function (o, i) { return '<li><a href="#/d/' + o.x.id + '"><span class="t">' + esc(o.x.title) + lock(o.x) + "</span>" + (o.x.kind ? '<span class="k">' + esc(o.x.kind) + "</span>" : "") + "</a></li>"; }).join("") + "</ol></nav>" : "";
  }
  // 역사(#/h/문서id, #/h/문서id/기록id): 웹에서 고친 기록(Notion '위키 수정 기록' 표)
  function fmtTime(iso) { var d = new Date(iso); return isNaN(d) ? "" : fmtDate(iso) + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); }
  function plainTxt(s) { return String(s || "").replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"); }
  function chars(x, y) {
    var p = 0; while (p < x.length && p < y.length && x[p] === y[p]) p++;
    var s2 = 0; while (s2 < x.length - p && s2 < y.length - p && x[x.length - 1 - s2] === y[y.length - 1 - s2]) s2++;
    return [esc(x.slice(0, p)) + "<del>" + esc(x.slice(p, x.length - s2)) + "</del>" + esc(x.slice(x.length - s2)), esc(y.slice(0, p)) + "<ins>" + esc(y.slice(p, y.length - s2)) + "</ins>" + esc(y.slice(y.length - s2))];
  }
  function diffHtml(a, b) {
    var A = plainTxt(a).split("\n"), B = plainTxt(b).split("\n"), n = A.length, m = B.length, i, j;
    if (n * m > 250000) return [esc(A.join("\n")), esc(B.join("\n"))];
    var L = []; for (i = n; i >= 0; i--) { L[i] = []; for (j = m; j >= 0; j--) L[i][j] = i === n || j === m ? 0 : A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]); }
    var oa = [], ob = [], da = [], db = [];
    function flush() {
      for (var k = 0; k < Math.max(da.length, db.length); k++) {
        var x = da[k], y = db[k];
        if (x != null && y != null) { var c = chars(x, y); oa.push('<span class="chg">' + c[0] + "</span>"); ob.push('<span class="chg">' + c[1] + "</span>"); }
        else if (x != null) oa.push('<span class="chg"><del>' + esc(x) + "</del></span>"); else ob.push('<span class="chg"><ins>' + esc(y) + "</ins></span>");
      }
      da = []; db = [];
    }
    i = 0; j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { flush(); oa.push(esc(A[i])); ob.push(esc(B[j])); i++; j++; }
      else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) db.push(B[j++]); else da.push(A[i++]);
    }
    flush(); return [oa.join("\n"), ob.join("\n")];
  }
  function viewHist(id, hid) {
    setMode("page"); q.value = ""; var dk = docById(id); title("역사" + (dk ? " · " + dk.title : ""));
    if (!S.ready) { main.innerHTML = '<section class="hist">' + skel() + "</section>"; return; }
    if (!isStaff()) { main.innerHTML = S.user ? note("수정 기록은 버핏서울 계정으로 로그인하면 볼 수 있어요.") : '<h1 class="rt">역사</h1><p class="state">수정 기록은 <a href="#" data-login>로그인</a>한 뒤에 볼 수 있어요.</p>'; return; }
    var back = '<p class="hback"><a href="' + (hid ? "#/h/" + id : id === "map" ? "#/map" : "#/d/" + id) + '">← ' + (hid ? "역사" : id === "map" ? "구성원 로드맵" : esc(dk ? dk.title : "문서로")) + "</a></p>";
    main.innerHTML = '<section class="hist">' + back + skel() + "</section>";
    var here = location.hash;
    if (!hid) {
      api("hist", { id: id }).then(function (H) {
        if (location.hash !== here) return;
        main.innerHTML = '<section class="hist">' + back + '<h1 class="rt">역사 <span class="cnt">' + esc(H.doc.title) + "</span></h1>" +
          (H.rows.length ? '<ol class="pl hl">' + H.rows.map(function (r) {
            var inner = '<span class="t">' + esc(r.sum || r.kind) + '</span><span class="k">' + (r.who ? av({ n: r.who, p: r.pic }) + " " : "") + esc(r.who || "") + " · " + fmtTime(r.t).slice(5).replace("-", ".") + "</span>";
            return "<li>" + (r.has ? '<a href="#/h/' + id + "/" + r.hid + '">' + inner + "</a>" : '<div class="hl-r">' + inner + "</div>") + "</li>";
          }).join("") + "</ol>" : note("아직 웹에서 고친 기록이 없어요.")) + "</section>";
      }).catch(function (e) { main.innerHTML = '<section class="hist">' + back + note(e.message, "bad") + "</section>"; });
      return;
    }
    api("hist1", { hid: hid }).then(function (R) {
      if (location.hash !== here) return;
      var r = R.row, df = diffHtml(r.before, r.after);
      main.innerHTML = '<section class="hist">' + back + '<h1 class="rt">' + esc(r.sum || r.kind) + "</h1>" +
        '<p class="meta">' + esc(r.who || "") + " · " + fmtTime(r.t) + "</p>" +
        '<div class="dif"><div><h2 class="rh">이전</h2><pre>' + (df[0] || '<span class="dim">없음</span>') + '</pre></div><div><h2 class="rh">바뀐 뒤</h2><pre>' + (df[1] || '<span class="dim">없음</span>') + "</pre></div></div>" +
        (R.canEdit && r.rev ? '<p class="msg" id="rv-m"></p><div class="acts"><button type="button" class="btn ghost" id="rv">이 버전으로 되돌리기</button></div>' : "") + "</section>";
      var rv = $("rv"); if (!rv) return;
      rv.onclick = function () {
        askBar("이 문단을 '이전' 내용으로 되돌릴까요? 되돌린 것도 역사에 남아요.", [{ l: "되돌리기", v: 1, go: 1 }, { l: "그만두기", v: 0 }]).then(function (v) { if (v) doRv(); });
      };
      function doRv() {
        rv.disabled = true; $("rv-m").className = "msg"; $("rv-m").textContent = "되돌리는 중…";
        api("revert", { hid: hid }).then(function () { delete S.docCache[id]; go("#/d/" + id); })
          .catch(function (e) { rv.disabled = false; $("rv-m").className = "msg bad"; $("rv-m").textContent = e.message; });
      }
    }).catch(function (e) { main.innerHTML = '<section class="hist">' + back + note(e.message, "bad") + "</section>"; });
  }

  // 시작: 기기에 남은 공개 목록으로 먼저 그리고, 서버 목록이 오면 바꿈
  store("tbw_docs", null);   // 옛 키(12/2 이전) 정리
  var hadTok = !!S.t;
  try { var H0 = JSON.parse(store(hkey(+(store("tbw_lv") || 0), hadTok)) || "null"); if (H0 && H0.docs) { S.docs = H0.docs; S.popular = H0.popular || []; S.recent = H0.recent || []; S.pq = H0.pq || []; S.pqAt = H0.at || 0; S.cached = true; } } catch (e) {}
  drawUser(); route();
  // 목록이 오기 전에 검색창에 입력하던 글자·커서는 다시 그린 뒤에도 그대로 둠
  loadList(true).then(function () {
    var h = location.hash, typing = document.activeElement === q, v = q.value, a0 = q.selectionStart, a1 = q.selectionEnd;
    if (document.body.className === "home" && !hadTok && !S.user && !S.editing) drawCards();   // 비로그인 대문: 카드만 바꿔 끼움(화면 전체를 다시 그리면 깜빡임)
    else if (!/^#\/d\//.test(h) || canEdit()) route();   // 문서 화면은 편집 권한일 때만 다시 그림([편집] 단추)
    else { var art = main.querySelector(".doc"), dd0 = docById(h.split("/")[2]), ft = art && art.querySelector(".dfoot");   // 목록이 늦게 오면 '다음에 볼 문서'만 덧붙임
      if (ft && dd0 && !art.querySelector(".nx")) ft.insertAdjacentHTML("beforebegin", nextDocs(dd0, dd0.kind || "", dd0.pos || [], dd0)); }
    drawNav(); drawCards();
    if (v && q.value !== v) { q.value = v; if (typing) { q.focus(); try { q.setSelectionRange(a0, a1); } catch (e) {} } }
    if (typing) suggest();
    setTimeout(function () { try { if (sessionStorage.getItem("tbw_warm")) return; sessionStorage.setItem("tbw_warm", "1"); } catch (e) { return; } api("warm").catch(function () {}); }, 1200);   // 본문 검색 캐시 미리 데우기(세션당 한 번)
  })
    .catch(function () { S.ready = true; drawUser(); if (!S.docs.length) main.insertAdjacentHTML("beforeend", note("목록을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.", "bad")); });

  // 대문 큰 로고: 누르면 위키 주소 복사(이동 없음). 위쪽 작은 로고는 대문으로 이동만
  document.querySelector(".logo-s").addEventListener("click", function (e) {
    if (document.body.className === "home") { e.preventDefault(); window.scrollTo(0, 0); }
    return;   // (12/2 BI) 작은 로고 = 대문으로만. 아래 주소 복사는 쓰지 않음
    var u = "https://teambutfit.github.io/";
    function fallback() { var t = document.createElement("textarea"); t.value = u; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (x) {} t.remove(); return ok; }
    (navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(u) : Promise.reject()).catch(function () { if (!fallback()) throw 0; })
      .then(function () { toast("링크가 복사되었어요"); }).catch(function () { toast("복사하지 못했어요"); });
  });

  window.TBW = { search: search, S: S, drawCards: drawCards, NFM: NFM, serBlock: serBlock, cleanPaste: cleanPaste };
})();
