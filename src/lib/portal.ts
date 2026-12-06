/**
 * A node moved to the end of the page (a sheet, a hint): a sheet opened inside another sheet, or inside a box that
 * holds fixed things in it (a transform, a container query), stands over the whole screen all the same.
 */
export function portal(node: HTMLElement) {
	document.body.appendChild(node);
	return { destroy: () => node.remove() };
}
