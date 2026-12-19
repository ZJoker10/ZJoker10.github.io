/**
 * Runtime-assembled email links. Static HTML never contains the full address
 * (only `user [at] domain` placeholders), so scrapers reading raw HTML do not
 * get a usable address; with JavaScript the real `mailto:` link is installed.
 */
export function installEmailLinks(email: string, root: ParentNode = document): void {
  root.querySelectorAll<HTMLAnchorElement>('[data-email-link]').forEach((a) => {
    a.href = `mailto:${email}`;
    a.removeAttribute('aria-disabled');
  });
  root.querySelectorAll<HTMLElement>('[data-email-text]').forEach((el) => {
    el.textContent = email;
  });
}
