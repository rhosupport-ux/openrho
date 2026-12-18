export const WIDGET_PATH = '/v1/visual-widgets/';

export function frameUrl(frame, widget, theme) {
  // A fragment stays inside the client. The frame request never carries chat content.
  return `${frame}#${encodeURIComponent(JSON.stringify({widget, theme}))}`;
}
