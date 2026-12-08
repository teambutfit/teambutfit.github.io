// 팀버핏 SOP 위키: Notion 본문(Notion식 마크다운 v2)을 화면(HTML)으로 바꿈
// 원칙: 원문에 들어 있는 HTML은 절대 그대로 내보내지 않음. 아는 표기만 우리 태그로 바꾸고 나머지는 글자로 보여 줌(안전)
(function (root) {
  "use strict";

  // (12/2 #50) 본문 이미지 자리 미리 잡기: 이 기기에서 한 번 본 이미지는 실제 가로·세로(주소의 ? 앞부분 기준, 기기에 기억), 처음 보는 이미지는 회색 4:3 자리
  function imgBox(src) {
    var r = null; try { r = JSON.parse(localStorage.getItem("tbw_ir") || "{}")[String(src).split("?")[0]]; } catch (e) {}
    return r ? ' width="' + r[0] + '" height="' + r[1] + '"' : ' class="ld"';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function attrs(str) { var o = {}, m, re = /([\w-]+)="([^"]*)"/g; while ((m = re.exec(str || ""))) o[m[1]] = m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&"); return o; }
  function colorClass(c) { return c && /^[a-z_]+$/.test(c) ? " c-" + c : ""; }
  // Notion이 Slack 메시지 링크를 slackMessage://호스트/채널/ts/ts 로 저장함 → 원래 https 주소로(12/3 k)
  function slackUrl(u) { var m = /^slackMessage:\/\/([\w.-]+\.slack\.com)\/([A-Z0-9]+)\/(\d+)\.(\d+)(?:[\/?#].*)?$/i.exec(u); return m ? "https://" + m[1] + "/archives/" + m[2] + "/p" + m[3] + m[4] : ""; }
  function safeUrl(u) { u = String(u || "").trim(); if (/^slackMessage:/i.test(u)) return slackUrl(u); return /^(https?:|mailto:|tel:|#)/i.test(u) ? u : ""; }

  // ── 한 줄 안의 서식 ─────────────────────────────────────────────
  function inline(src, opt) {
    var keep = [];
    function ph(html) { keep.push(html); return "" + (keep.length - 1) + ""; }
    function link(url, cls) {
      var u = safeUrl(url), r = opt && opt.link ? opt.link(u) : null;
      if (r) return '<a class="in' + (cls ? " " + cls : "") + '" href="' + esc(r) + '" data-u="' + esc(u) + '">';
      return '<a' + (cls ? ' class="' + cls + '"' : "") + ' href="' + esc(u || "#") + '" data-u="' + esc(u) + '" target="_blank" rel="noopener">';
    }
    var s = String(src);
    s = s.replace(/`([^`\n]+)`/g, function (_, c) { return ph("<code>" + esc(c) + "</code>"); });
    s = s.replace(/\\\n/g, function () { return ph("<br>"); });
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|~<>$&:"'=^])/g, function (_, c) { return ph(esc(c)); });
    s = s.replace(/<br\s*\/?>/g, function () { return ph("<br>"); });
    s = s.replace(/<code>([\s\S]*?)<\/code>/g, function (_, c) { return ph("<code>" + esc(c.replace(/\\(.)/g, "$1")) + "</code>"); });
    s = s.replace(/<(\/?)(b|i|s|u|strong|em)>/g, function (_, close, t) { var tag = { b: "strong", i: "em", s: "s", u: "u", strong: "strong", em: "em" }[t]; return ph("<" + close + tag + ">"); });
    s = s.replace(/<span([^>]*)>/g, function (_, a) { var x = attrs(a); return ph('<span class="' + (colorClass(x.color) + (x.underline === "true" ? " u-l" : "")).trim() + '">'); });   // (12/3 n) Notion 밑줄 = <span underline="true"> → .u-l
    s = s.replace(/<\/span>/g, function () { return ph("</span>"); });
    // 멘션은 원문을 data-raw에 담아 둠 → 편집 상자에서 글자를 안 건드리면 저장 때 원문 그대로(12/2)
    function keepRaw(a, all, t) { return /[\ue000\ue001]/.test(all) ? a : a.replace(/^<a /, '<a data-raw="' + esc(all) + '" data-t="' + esc(t) + '" '); }
    s = s.replace(/<(mention(?:-[\w-]+)?)(\s[^>]*?)?>([^<\n]*)<\/\1>/g, function (all, tg, a, t) { return ph(keepRaw(link(attrs(a).url, "mention"), all, t) + esc(t) + "</a>"); });
    s = s.replace(/<mention([^>]*?)\/>/g, function (_, a) { var x = attrs(a); return ph(link(x.url, "mention") + "문서</a>"); });
    s = s.replace(/<mention([^>]*)>/g, function (_, a) { return ph(link(attrs(a).url, "mention")); });
    s = s.replace(/<\/mention>/g, function () { return ph("</a>"); });
    s = s.replace(/<date([^>]*?)\/?>/g, function (_, a) { var x = attrs(a); return ph(esc((x.start || "") + (x["start-time"] ? " " + x["start-time"] : "") + (x.end ? " ~ " + x.end : ""))); });
    s = s.replace(/<link-preview([^>]*?)\/?>/g, function (_, a) { var x = attrs(a); return ph(link(x.url) + esc(x.url || "") + "</a>"); });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_, alt, u) { if (/wiki-image-placeholder/i.test(u)) return ""; return ph('<img class="inl" loading="lazy" alt="' + esc(alt) + '" src="' + esc(safeUrl(u)) + '">'); });
    s = s.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, function (_, t, u) { return safeUrl(u) ? ph(link(u)) + t + ph("</a>") : t; });
    s = s.replace(/\[\^(https?:[^\]\s]+)\]/g, function (_, u) { return ph(link(u, "cite") + "출처</a>"); });
    s = esc(s);
    s = s.replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>").replace(/\*([^*\n]+?)\*/g, "<em>$1</em>").replace(/~~([^~]+?)~~/g, "<s>$1</s>");
    s = s.replace(/\n/g, "<br>");
    for (var guard = 0; guard < 6 && s.indexOf("") >= 0; guard++) s = s.replace(/(\d+)/g, function (_, i) { return keep[+i]; });
    return s;
  }

  // ── 덩어리(블록) 나누기 ─────────────────────────────────────────
  var BOX = "toggle|callout|quote|columns|column|synced-block-reference|synced-block|ul|ol|li|tabs|tab|p|h1|h2|h3|h4|todo|table|meeting-notes|mail";
  var OPEN = new RegExp("^<(" + BOX + ")(\\s[^>]*)?>(.*)$");
  var NOTITLE = { column: 1, callout: 1, quote: 1, columns: 1, ul: 1, ol: 1, tabs: 1, "synced-block": 1, "synced-block-reference": 1, "meeting-notes": 1 };
  var LIST = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;

  function parse(lines) {
    var out = [], i = 0, n = lines.length, m;
    function startsBlock(l) {
      return l === "" || OPEN.test(l) || /^(#{1,4}\s|```|\$\$$|-{3,}$|>\s?|\||!\[|<)/.test(l) || LIST.test(l);
    }
    while (i < n) {
      var l = lines[i];
      if (l.trim() === "") { i++; continue; }
      // 코드
      if ((m = /^(`{3,})(.*)$/.exec(l))) {
        var fence = m[1], lang = m[2].trim(), buf = []; i++;
        while (i < n && lines[i].trim() !== fence) buf.push(lines[i++]);
        i++; out.push({ t: "code", lang: lang, text: buf.join("\n") }); continue;
      }
      if (l.trim() === "$$") { var eq = []; i++; while (i < n && lines[i].trim() !== "$$") eq.push(lines[i++]); i++; out.push({ t: "code", lang: "수식", text: eq.join("\n") }); continue; }
      if (/^-{3,}$/.test(l.trim())) { out.push({ t: "hr" }); i++; continue; }
      if (/^<p\s*\/>$/.test(l.trim())) { out.push({ t: "empty" }); i++; continue; }
      // 상자형 태그(토글·콜아웃·단 등)
      if ((m = OPEN.exec(l)) && !/\/>\s*$/.test(l)) {
        var tag = m[1], a = attrs(m[2]), rest = m[3], close = "</" + tag + ">", inner = [];
        if (rest.slice(-close.length) === close && rest.indexOf("<" + tag) < 0) {           // 한 줄짜리
          inner = [rest.slice(0, -close.length)]; i++;
        } else {
          if (rest !== "") inner.push(rest);
          var depth = 1; i++;
          var reOpen = new RegExp("^<" + tag + "(\\s[^>]*)?>"), selfClose = /\/>\s*$/;
          while (i < n) {
            var x = lines[i];
            if (reOpen.test(x) && !selfClose.test(x) && x.slice(-close.length) !== close) depth++;
            if (x.trim() === close) { depth--; if (depth === 0) { i++; break; } }
            else if (depth === 1 && x.slice(-close.length) === close && !reOpen.test(x)) { inner.push(x.slice(0, -close.length)); i++; depth = 0; break; }
            inner.push(x); i++;
          }
        }
        if (tag === "table") { out.push({ t: "htable", a: a, raw: inner.join("\n") }); continue; }
        var title = [], k = 0;
        if (!NOTITLE[tag]) { while (k < inner.length && inner[k].trim() !== "") title.push(inner[k++]); }
        out.push({ t: tag, a: a, title: title.join("\n"), kids: parse(inner.slice(k)) }); continue;
      }
      // 여러 줄에 걸친 이미지·DB 등(<image ...>설명</image>)
      if ((m = /^<(image|embed|bookmark|file|video|audio|pdf|page|database|folder)(\s[^>]*?)?>(.*)$/.exec(l.trim())) && !/\/>$/.test(l.trim()) && m[3].indexOf("</" + m[1] + ">") < 0) {
        var mt = m[1], ma = attrs(m[2]), mbuf = m[3] ? [m[3]] : []; i++;
        var mc = "</" + mt + ">";
        while (i < n) { var ml = lines[i++]; if (ml.trim() === mc) break; if (ml.slice(-mc.length) === mc) { mbuf.push(ml.slice(0, -mc.length)); break; } mbuf.push(ml); }
        out.push({ t: "x-" + mt, a: ma, text: mbuf.join("\n").trim() }); continue;
      }
      // 한 줄 태그(이미지·임베드·하위 페이지 등)
      if ((m = /^<(image|embed|bookmark|file|video|audio|pdf|page|database|folder|unknown|table-of-contents|custom-block|equation|external_object_instance)(\s[^>]*?)?(?:\/>|>(.*?)<\/\1>)\s*$/.exec(l.trim()))) {
        out.push({ t: "x-" + m[1], a: attrs(m[2]), text: m[3] || "" }); i++; continue;
      }
      if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { out.push({ t: "h", lv: m[1].length, text: m[2].replace(/\s*\\?\{\s*[a-z_\\]+="[^"]*"(\s+[a-z_\\]+="[^"]*")*\s*\\?\}\s*$/, "") }); i++; continue; }   // 제목 뒤 {color="gray_bg"} 같은 속성은 버림(12/1)
      if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(l.trim()))) { out.push({ t: "x-image", a: { source: m[2] }, text: m[1] }); i++; continue; }
      // 목록(들여쓴 줄은 그 항목의 하위)
      if ((m = LIST.exec(l))) {
        var ordered = !!m[3], items = [], base = m[1].length;
        while (i < n && (m = LIST.exec(lines[i])) && m[1].length === base && !!m[3] === ordered) {
          var text = m[4], kids = [], todo = /^\[( |x|X)\]\s+(.*)$/.exec(text); i++;
          while (i < n && (lines[i].trim() === "" ? (i + 1 < n && /^(\t|\s{2,})/.test(lines[i + 1]) && lines[i + 1].search(/\S/) > base) : lines[i].search(/\S/) > base)) kids.push(lines[i++]);
          var cut = Math.min.apply(null, kids.filter(function (z) { return z.trim() !== ""; }).map(function (z) { return z.search(/\S/); }).concat([99]));
          items.push({ text: todo ? todo[2] : text, todo: todo ? (todo[1] !== " ") : null, kids: parse(kids.map(function (z) { return z.slice(Math.min(cut, z.length)); })) });
        }
        out.push({ t: "list", ordered: ordered, start: ordered ? 1 : 0, items: items }); continue;
      }
      if (/^>\s?/.test(l)) { var q = []; while (i < n && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, "")); out.push({ t: "quote", a: {}, title: "", kids: parse(q) }); continue; }
      // 표(| 로 그린 것)
      if (/^\|/.test(l) && i + 1 < n && /^\|?\s*:?-{2,}/.test(lines[i + 1])) {
        var rows = []; while (i < n && /^\|/.test(lines[i])) rows.push(lines[i++]);
        var cells = rows.filter(function (_, r) { return r !== 1; }).map(function (r) {
          return r.replace(/^\|/, "").replace(/\|\s*$/, "").split(/(?<!\\)\|/).map(function (c) { return c.trim(); });
        });
        out.push({ t: "table", head: true, rows: cells }); continue;
      }
      // 문단
      var p = [l]; i++;
      while (i < n && !startsBlock(lines[i])) p.push(lines[i++]);
      out.push({ t: "para", text: p.join("\n") });
    }
    return out;
  }

  // ── 화면 만들기 ────────────────────────────────────────────────
  function render(nodes, opt, st) {
    return nodes.map(function (b) { return block(b, opt, st); }).join("");
  }
  function media(b, opt) {
    var t = String(b.text || "").trim(); if (/^이미지\s*설명\s*\(캡션\)$/.test(t)) t = "";   // 비었거나 틀의 '이미지 설명(캡션)' 그대로면 캡션 없음(12/1)
    var src = safeUrl(b.a.source || b.a.url || ""), cap = t ? "<figcaption>" + inline(t, opt) + "</figcaption>" : "";
    return { src: src, cap: cap };
  }
  function block(b, opt, st) {
    var title = b.title ? inline(b.title, opt) : "", a = b.a || {}, m, kids = "";
    // 제목 달린 토글은 목차 순서가 맞도록 자기 자리를 먼저 잡고 안쪽을 그림
    var pre = b.t === "toggle" ? { id: "s" + (++st.n), hl: /^h[1-4]$/.test(a.heading || "") ? a.heading : "" } : null;
    if (pre && pre.hl) st.toc.push({ lv: +pre.hl.slice(1), id: pre.id, html: title });
    if (b.kids) kids = render(b.kids, opt, st);
    switch (b.t) {
      case "para": return opt.skipPara && opt.skipPara(b.text) ? "" : "<p>" + inline(b.text, opt) + "</p>";
      case "p": if (opt.skipPara && opt.skipPara(b.title)) return ""; return '<p class="' + colorClass(a.color).trim() + '">' + title + "</p>" + kids;
      case "empty": return '<p class="gap"></p>';
      case "h": case "h1": case "h2": case "h3": case "h4":
        var lv = b.t === "h" ? b.lv : +b.t.slice(1), txt = b.t === "h" ? inline(b.text, opt) : title, id = "s" + (++st.n);
        st.toc.push({ lv: lv, id: id, html: txt, gb: /gray/.test(String(a.color || "")) });   // (12/3 z6) 회색 큰 제목 = 문서 뼈대
        return "<h" + (lv + 1) + ' id="' + id + '">' + txt + "</h" + (lv + 1) + ">";
      case "hr": return "<hr>";
      case "code": return '<pre><code>' + esc(b.text) + "</code></pre>";
      case "toggle":
        var hl = pre.hl, tid = pre.id;
        return '<details id="' + tid + '" class="tg' + (hl ? " tg-" + hl : "") + (hl ? "" : colorClass(a.color)) + '"><summary>' + (title || "&nbsp;") + '</summary><div class="tg-b">' + kids + "</div></details>";
      case "callout":
        return '<div class="callout' + colorClass(a.color || "gray_bg") + '">' + (a.icon && !/^(https?:|\/)/.test(a.icon) ? '<span class="ico">' + esc(a.icon) + "</span>" : "") + '<div class="callout-b">' + (title ? "<p>" + title + "</p>" : "") + kids + "</div></div>";
      case "quote": return '<blockquote class="' + colorClass(a.color).trim() + '">' + (title ? "<p>" + title + "</p>" : "") + kids + "</blockquote>";
      case "columns": return '<div class="cols">' + kids + "</div>";
      case "column": return '<div class="col"' + (a.ratio && /^\d+(\.\d+)?$/.test(a.ratio) ? ' style="flex:' + a.ratio + ' 1 0"' : "") + ">" + (title ? "<p>" + title + "</p>" : "") + kids + "</div>";
      case "synced-block": case "synced-block-reference": return /^(<p class="gap"><\/p>|\s)*$/.test(kids) ? "" : kids;
      case "meeting-notes": case "mail": case "tabs": return kids;
      case "tab": return '<div class="tabp">' + (title ? "<h4>" + title + "</h4>" : "") + kids + "</div>";
      case "ul": case "ol": return "<" + b.t + ">" + kids + "</" + b.t + ">";
      case "li": return '<li class="' + colorClass(a.color).trim() + '">' + title + kids + "</li>";
      case "todo": return '<div class="todo"><span class="box' + (a.checked === "true" ? " on" : "") + '"></span><div>' + title + kids + "</div></div>";
      case "list":
        var tag = b.ordered ? "ol" : "ul";
        return "<" + tag + ">" + b.items.map(function (it) {
          var body = inline(it.text, opt) + render(it.kids, opt, st);
          return it.todo === null ? "<li>" + body + "</li>" : '<li class="todo-li"><span class="box' + (it.todo ? " on" : "") + '"></span><div>' + body + "</div></li>";
        }).join("") + "</" + tag + ">";
      case "table":
        return '<div class="tbl"><table>' + b.rows.map(function (r, ri) {
          var c = ri === 0 && b.head ? "th" : "td";
          return "<tr>" + r.map(function (x) { return "<" + c + ">" + inline(x, opt) + "</" + c + ">"; }).join("") + "</tr>";
        }).join("") + "</table></div>";
      case "htable":
        var head = a["header-row"] === "true", hcol = a["header-column"] === "true", ri = 0, html = "", re = /<tr([^>]*)>([\s\S]*?)<\/tr>/g;
        while ((m = re.exec(b.raw))) {
          var ci = 0, cre = /<t[dh]([^>]*)>([\s\S]*?)<\/t[dh]>/g, c, row = "";
          while ((c = cre.exec(m[2]))) { var th = (head && ri === 0) || (hcol && ci === 0) ? "th" : "td"; row += "<" + th + ' class="' + colorClass(attrs(c[1]).color).trim() + '">' + inline(c[2].trim(), opt) + "</" + th + ">"; ci++; }
          html += '<tr class="' + colorClass(attrs(m[1]).color).trim() + '">' + row + "</tr>"; ri++;
        }
        return '<div class="tbl"><table>' + html + "</table></div>";
      case "x-image":
        m = media(b, opt);
        return m.src ? '<figure><img loading="lazy" alt=""' + imgBox(m.src) + ' src="' + esc(m.src) + '">' + m.cap + "</figure>" : '<p class="note">이미지를 불러올 수 없어요</p>';
      case "x-video": m = media(b, opt); return m.src ? '<figure><video controls preload="metadata" src="' + esc(m.src) + '"></video>' + m.cap + "</figure>" : "";
      case "x-audio": m = media(b, opt); return m.src ? '<figure><audio controls src="' + esc(m.src) + '"></audio>' + m.cap + "</figure>" : "";
      case "x-file": case "x-pdf": m = media(b, opt); return m.src ? '<p><a class="file" href="' + esc(m.src) + '" target="_blank" rel="noopener">📎 ' + (b.text ? inline(b.text, opt) : "첨부 파일") + "</a></p>" : "";
      case "x-embed": case "x-bookmark":
        m = media(b, opt);
        if (!m.src || (opt && opt.skipEmbed && opt.skipEmbed(m.src))) return "";
        return '<p><a class="card" href="' + esc(m.src) + '" target="_blank" rel="noopener">' + esc(m.src.replace(/^https?:\/\//, "").slice(0, 80)) + "</a></p>";
      case "x-page": case "x-database": case "x-folder":
        var u = safeUrl(a.url), r = opt && opt.link ? opt.link(u) : null;
        return '<p><a class="card' + (r ? " in" : "") + '" href="' + esc(r || u || "#") + '"' + (r ? "" : ' target="_blank" rel="noopener"') + ">" + (b.t === "x-database" ? "🗂 " : "📄 ") + (b.text ? inline(b.text, opt) : b.t === "x-database" ? "Notion 표 보기" : "하위 문서") + "</a></p>";
      case "x-table-of-contents": return "";            // 웹이 위쪽에 목차를 따로 만들어서 중복을 피함
      case "x-equation": return "<pre><code>" + esc(b.text) + "</code></pre>";
      case "x-unknown": case "x-custom-block": case "x-external_object_instance":
        return '<p class="note">Notion에서만 보이는 내용이 있어요' + (safeUrl(a.url) ? ' · <a href="' + esc(safeUrl(a.url)) + '" target="_blank" rel="noopener">Notion에서 보기</a>' : "") + "</p>";
      default: return "";
    }
  }

  // md → { html, toc }
  // 대표 이미지: 첫 제목(## 또는 제목 토글)보다 위에 있는 첫 이미지. opt.lead가 있으면 본문에서 빼서 따로 돌려줌
  function isPh(b) { return b.t === "x-image" && /wiki-image-placeholder/i.test((b.a || {}).source || (b.a || {}).url || ""); }
  function isHead(b) { return b.t === "h" || /^h[1-4]$/.test(b.t) || (b.t === "toggle" && /^h[1-4]$/.test((b.a || {}).heading || "")); }
  function toHtml(md, opt) {
    var st = { n: 0, toc: [] }, nodes = parse(String(md || "").replace(/\r\n?/g, "\n").split("\n")), lead = null;
    opt = opt || {};
    // 문서 틀: 첫 제목 위 '단'(왼쪽 목차 블록, 오른쪽 대표 이미지) → 웹의 목차+대표 이미지 배치로 대신하고 단은 통째로 그리지 않음
    var head = null;
    function find(list, t) { for (var q = 0; q < list.length; q++) { if (list[q].t === t) return list[q]; if (list[q].kids) { var f = find(list[q].kids, t); if (f) return f; } } return null; }
    if (opt.lead) for (var c = 0; c < nodes.length && !isHead(nodes[c]); c++) {
      if (nodes[c].t === "columns" && (find(nodes[c].kids || [], "x-table-of-contents") || find(nodes[c].kids || [], "x-image"))) {
        head = nodes.splice(c, 1)[0]; var im = find(head.kids || [], "x-image");
        if (im && !isPh(im)) { var mm = media(im, opt); if (mm.src) lead = { src: mm.src, cap: mm.cap.replace(/^<figcaption>|<\/figcaption>$/g, "") }; }
        break;
      }
    }
    // 문서 틀의 자리 그림(wiki-image-placeholder)은 대표·본문 어디에도 그리지 않음(없는 것처럼)
    (function prune(list) { for (var k = list.length - 1; k >= 0; k--) { if (isPh(list[k])) list.splice(k, 1); else if (list[k].kids) prune(list[k].kids); } })(nodes);
    // 대표 이미지 2: 첫 제목(개요) 바로 아래 맨 처음 블록이 이미지일 때(제목 토글이면 그 안의 첫 블록)
    function take(list, i) { var m = media(list[i], opt); if (!m.src) return false; lead = { src: m.src, cap: m.cap.replace(/^<figcaption>|<\/figcaption>$/g, "") }; list.splice(i, 1); return true; }
    function firstReal(list, i) { while (i < list.length && list[i].t === "empty") i++; return i; }
    if (opt.lead && !head) {
      for (var i = 0; i < nodes.length && !isHead(nodes[i]); i++) if (nodes[i].t === "x-image") { take(nodes, i); break; }
      if (!lead && i < nodes.length && isHead(nodes[i])) {
        var h = nodes[i], list = h.t === "toggle" ? (h.kids || []) : nodes, j = firstReal(list, h.t === "toggle" ? 0 : i + 1);
        if (j < list.length && list[j].t === "x-image") take(list, j);
      }
    }
    var html = render(nodes, opt, st);
    return { html: html, toc: st.toc, lead: lead };
  }
  // 검색용: 서식을 뺀 글자만
  function toText(md) {
    return String(md || "").replace(/<[^>]+>/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\\(.)/g, "$1").replace(/[#*`>|~-]+/g, " ").replace(/\s+/g, " ").trim();
  }


  // ── 문단 편집용(12/1 밤): 원문 줄 위치 그대로 나누기 ──────────────────
  // sections(md): 맨 바깥(상자 안이 아닌) 제목마다 {lv, a(제목 첫 줄), b(제목 다음 줄), end(문단 끝, 다음 같은 급 이상 제목 전), text, form, attrs}
  // chunks(lines): 문단 본문 줄을 맨 바깥 블록 단위로 {raw, kind, gap(앞의 빈 줄 글자)} 로 나눔. 원문 글자를 한 글자도 바꾸지 않음
  var INL = /^(span|mention-[\w-]+|mention|b|i|u|s|strong|em|code|br|a|date|link-preview|empty-block|p|img)$/;
  function opener(l) {
    var m = /^<([a-z][\w-]*)(\s[^>]*)?>(.*)$/.exec(l); if (!m || INL.test(m[1])) return "";
    if (/\/>\s*$/.test(l) && l.indexOf(">") === l.length - 1) return "";
    if (m[3].indexOf("</" + m[1] + ">") >= 0) return "";
    return m[1];
  }
  function walkTop(lines, from, to, cb) {      // 맨 바깥 줄마다 cb(i, 깊이 0인지)
    var stack = [], fence = null;
    for (var i = from; i < to; i++) {
      var l = lines[i], t = l.trim(), m;
      if (fence) { if (t === fence) fence = null; cb(i, false); continue; }
      var top = !stack.length;
      if ((m = /^(`{3,})/.exec(t))) { fence = m[1]; cb(i, top, "fence"); continue; }
      cb(i, top);
      if (stack.length && t === "</" + stack[stack.length - 1] + ">") { stack.pop(); continue; }
      var o = opener(t); if (o) stack.push(o);
    }
  }
  function sections(md) {
    var lines = String(md || "").replace(/\r\n?/g, "\n").split("\n"), heads = [], skip = -1;
    walkTop(lines, 0, lines.length, function (i, top) {
      if (!top || i <= skip) return;
      var l = lines[i], m;
      if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { heads.push({ lv: m[1].length, a: i, b: i + 1, text: m[2], form: "md" }); return; }
      if ((m = /^<h([1-4])(\s[^>]*)?>(.*)$/.exec(l))) {
        var lv = +m[1], close = "</h" + lv + ">", rest = m[3];
        if (rest.slice(-close.length) === close) { heads.push({ lv: lv, a: i, b: i + 1, text: rest.slice(0, -close.length), form: "tag1", attrs: m[2] || "" }); return; }
        var j = i + 1, buf = rest ? [rest] : []; while (j < lines.length && lines[j].trim() !== close) buf.push(lines[j++].trim());
        heads.push({ lv: lv, a: i, b: j + 1, text: buf.join(" ").trim(), form: "tagN", attrs: m[2] || "" }); skip = j;
      }
    });
    heads.forEach(function (h, k) {
      var e = lines.length; for (var z = k + 1; z < heads.length; z++) if (heads[z].lv <= h.lv) { e = heads[z].a; break; }
      while (e > h.b && lines[e - 1].trim() === "") e--;
      h.end = e;
    });
    return { lines: lines, heads: heads };
  }
  function chunks(lines) {
    var out = [], cur = null, gap = [], inList = false;
    function close() { if (cur) out.push(cur); cur = null; }
    walkTop(lines, 0, lines.length, function (i, top, f) {
      var l = lines[i];
      if (!top) { if (cur) cur.lines.push(l); return; }
      if (l.trim() === "") { close(); inList = false; gap.push(l); return; }
      if (cur && cur.kind === "list" && /^[\t ]/.test(l)) { cur.lines.push(l); return; }
      if (cur && cur.kind === "list" && LIST.test(l) && !/^\s/.test(l)) { cur.lines.push(l); return; }
      if (cur && cur.kind === "table" && /^\|/.test(l)) { cur.lines.push(l); return; }
      if (cur && cur.kind === "quote" && /^>/.test(l)) { cur.lines.push(l); return; }
      close();
      var kind = f === "fence" ? "lock" : /^#{1,6}\s/.test(l) || /^<h[1-6][\s>]/.test(l) ? "h" : LIST.test(l) ? "list" : /^\|/.test(l) ? "table" : /^>/.test(l) ? "quote"
        : /^<(p|empty-block)\s*\/>$/.test(l.trim()) ? "empty" : /^<callout[\s>]/.test(l) ? "callout" : /^-{3,}$/.test(l.trim()) ? "lock"
        : /^<(span|mention|b|i|u|s|strong|em|code|br|date|link-preview)[\s>\/-]/.test(l) || !/^</.test(l) ? (/^!\[/.test(l) ? "lock" : "para") : "lock";
      cur = { kind: kind, lines: [l], gap: gap }; gap = [];
      if (kind === "h" && /^<h[1-6][\s>]/.test(l) && !/<\/h[1-6]>\s*$/.test(l)) cur.kind = "lockh";
    });
    close();
    out.forEach(function (c) {
      c.raw = c.lines.join("\n");
      if (c.kind === "lockh") { c.kind = /<\/h[1-6]>\s*$/.test(c.raw) ? "h" : "lock"; }
      if (c.kind === "callout") {                       // 안에 다른 상자·표·이미지가 있으면 통째로 보존
        var inner = c.lines.slice(1, -1);
        if (inner.some(function (z) { var t = z.trim(); return opener(t) || /^(<(image|video|file|pdf|audio|embed|bookmark|table|database|page|toggle|columns)|\||!\[|```)/.test(t); })) c.kind = "lock";
      }
      if (c.kind === "table" || c.kind === "quote") c.kind = "lock";
    });
    return out;
  }

  root.NFM = { toHtml: toHtml, toText: toText, inline: inline, esc: esc, sections: sections, chunks: chunks };
})(typeof window !== "undefined" ? window : this);
