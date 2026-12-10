/**
 * Copying from the disassembly or the memory dump gives one line per row.
 *
 * The site renders each row as its own <pre>, and Firefox (and rich-text
 * editors pasting the HTML) put a blank line between consecutive <pre>
 * blocks. This replaces the copied text with the selected part of each row,
 * joined by single newlines, as plain text.
 */

const BOXES = "#asmbox, #memorybox";

export function installLineCopy() {
  document.addEventListener("copy", (ev) => {
    const sel = getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !ev.clipboardData) return;
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const box = (common instanceof Element ? common : common.parentElement)?.closest(BOXES);
    if (!box) return;
    const lines: string[] = [];
    for (const pre of box.querySelectorAll("pre")) {
      if (!range.intersectsNode(pre)) continue;
      const part = document.createRange();
      part.selectNodeContents(pre);
      if (pre.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
      if (pre.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
      lines.push(part.toString().replace(/\r?\n$/, ""));
    }
    if (lines.length === 0) return;
    ev.clipboardData.setData("text/plain", lines.join("\n"));
    ev.preventDefault();
  });
}
