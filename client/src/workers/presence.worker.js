import wasm from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";

// Looks for a person in one small picture at a time and answers with a word.
// Pictures are closed at once and never leave this worker.
const model =
  import.meta.env.VITE_PRESENCE_MODEL_URL ||
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/latest/efficientdet_lite0.tflite";

// The library reports usage metrics by default. Only its own two files may load.
const load = self.fetch.bind(self);
const files = [wasm, model].map((path) => new URL(path, self.location.href).href);
self.fetch = (request, options) => {
  const url = new URL(typeof request === "string" ? request : (request.url ?? request), self.location.href).href;
  return files.includes(url) ? load(request, options) : Promise.reject(new TypeError("Blocked"));
};

async function start() {
  const [{ ObjectDetector }, loader] = await Promise.all([
    import("@mediapipe/tasks-vision"),
    import("@mediapipe/tasks-vision/vision_wasm_module_internal.js"),
  ]);
  self.ModuleFactory = loader.default;
  return ObjectDetector.createFromOptions(
    { wasmLoaderPath: "", wasmBinaryPath: wasm },
    {
      baseOptions: { modelAssetPath: model, delegate: "CPU" },
      runningMode: "IMAGE",
      categoryAllowlist: ["person"],
      scoreThreshold: 0.35,
      maxResults: 1,
    },
  );
}

const ready = start();
ready.then(
  () => postMessage("ready"),
  () => postMessage("detector_unavailable"),
);
self.onmessage = async ({ data: picture }) => {
  try {
    const detector = await ready;
    postMessage(detector.detect(picture).detections.length ? "person" : "no_person");
  } catch {
    postMessage("detector_unavailable");
  } finally {
    picture.close();
  }
};
