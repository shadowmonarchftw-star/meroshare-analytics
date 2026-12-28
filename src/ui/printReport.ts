/**
 * Prints an HTML document from a hidden frame. A blob page with its own print button does not work
 * here, because the extension's content security policy blocks inline scripts.
 */
export function printHtmlDocument(html: string): void {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0;';
  frame.setAttribute('aria-hidden', 'true');
  frame.onload = () => {
    const view = frame.contentWindow;
    if (!view) return;
    view.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 0));
    view.focus();
    view.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
