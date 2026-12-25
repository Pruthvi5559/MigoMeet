// Keep subscription lifetimes separate from positioning and visual state.
export function attachTrack(track, element, onRatio) {
  const read = () => {
    if (element.videoWidth && element.videoHeight) onRatio(element.videoWidth / element.videoHeight);
  };
  if (onRatio) {
    element.addEventListener("loadedmetadata",read);
    element.addEventListener("resize",read);
  }
  track.attach(element);
  if (onRatio) read();
  return () => {
    if (onRatio) {
      element.removeEventListener("loadedmetadata",read);
      element.removeEventListener("resize",read);
    }
    track.detach(element);
  };
}
