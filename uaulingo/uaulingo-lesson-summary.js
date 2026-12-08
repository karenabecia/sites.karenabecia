(() => {
  'use strict';

  const escapeText = value => value.replace(/[&<>]/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;'}[char]));
  const inline = value => escapeText(value).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');

  function render(value) {
    const blocks = [];
    let group = [];
    let type = '';
    const flush = () => {
      if (!group.length) return;
      if (type === 'paragraph') blocks.push('<p>' + group.map(inline).join('<br>') + '</p>');
      else blocks.push('<' + type + '>' + group.map(text => '<li>' + text.split('\n').map(inline).join('<br>') + '</li>').join('') + '</' + type + '>');
      group = [];
      type = '';
    };
    for (const line of String(value ?? '').replace(/\r\n?/g, '\n').split('\n')) {
      if (!line.trim()) {
        flush();
        continue;
      }
      const bullet = line.match(/^\s*[-*•]\s+(.+)/);
      const numbered = line.match(/^\s*\d+\.\s+(.+)/);
      if ((type === 'ul' || type === 'ol') && !bullet && !numbered && /^ {2,}\S/.test(line)) {
        group[group.length - 1] += '\n' + line.trimStart();
        continue;
      }
      const nextType = bullet ? 'ul' : numbered ? 'ol' : 'paragraph';
      if (nextType !== type) flush();
      type = nextType;
      group.push(bullet?.[1] ?? numbered?.[1] ?? line);
    }
    flush();
    return blocks.join('');
  }

  window.UauLessonSummary = {render};
})();
