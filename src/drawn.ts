/** Resolves once the page has had a chance to draw. A hidden page draws nothing, so it does not wait for it. */
export const drawn = (): Promise<void> => new Promise((resolve) => {
  const late = setTimeout(resolve, 120);
  requestAnimationFrame(() => setTimeout(() => { clearTimeout(late); resolve(); }));
});
