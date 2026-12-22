function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(line: string): string {
  let out = escapeHtml(line);
  // Inline code first so markers inside backticks are preserved
  const codePlaceholders: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(`<code class="md-inline-code">${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Web links [label](https://...)
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a class="md-link" href="$2" target="_blank" rel="noreferrer">$1</a>',
  );
  // Local file links [label](file:///...)
  out = out.replace(
    /\[([^\]]+)\]\((file:\/\/\/[^\s)]+)\)/g,
    '<code class="md-inline-code" title="$2">$1</code>',
  );
  // Bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codePlaceholders[Number(idx)] ?? '');
  return out;
}

export function renderMarkdown(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const html: string[] = [];

  let inCodeBlock = false;
  let codeLang = '';
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let paraLines: string[] = [];

  function flushPara() {
    if (paraLines.length === 0) return;
    html.push(`<p class="md-p">${paraLines.map(renderInline).join('<br>')}</p>`);
    paraLines = [];
  }

  function flushList() {
    if (!listType) return;
    html.push(listType === 'ul' ? '</ul>' : '</ol>');
    listType = null;
  }

  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      flushPara();
      flushList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = line.trim().slice(3).trim();
        codeLines = [];
      } else {
        const langBadge = codeLang ? `<div class="md-code-lang">${escapeHtml(codeLang)}</div>` : '';
        html.push(
          `<div class="md-code-wrap">${langBadge}<pre class="md-pre"><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`,
        );
        inCodeBlock = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (trimmed === '') {
      flushPara();
      flushList();
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      flushList();
      const level = Math.min(4, headingMatch[1].length);
      html.push(`<h${level} class="md-h md-h${level}">${renderInline(headingMatch[2])}</h${level}>`);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushPara();
      flushList();
      html.push('<hr class="md-hr">');
      continue;
    }

    // Unordered list
    const ulMatch = line.match(/^\s*[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
        html.push('<ul class="md-list">');
      }
      html.push(`<li>${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
        html.push('<ol class="md-list">');
      }
      html.push(`<li>${renderInline(olMatch[1])}</li>`);
      continue;
    }

    flushList();
    paraLines.push(line);
  }

  flushPara();
  flushList();

  if (inCodeBlock) {
    const langBadge = codeLang ? `<div class="md-code-lang">${escapeHtml(codeLang)}</div>` : '';
    html.push(
      `<div class="md-code-wrap">${langBadge}<pre class="md-pre"><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`,
    );
  }

  return html.join('');
}
