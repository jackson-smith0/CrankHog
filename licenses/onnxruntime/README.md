# ONNX Runtime licence files

ONNX Runtime 1.31.1 (MIT, © Microsoft Corporation) runs the natural coach voices and ships in the Mac app at `Contents/Resources/kokoro-runtime` (see `electron-builder.yml`). Its npm packages (`onnxruntime-node`, `onnxruntime-common`) don't include these texts, so they are kept here and packed next to the binary.

`LICENSE` and `ThirdPartyNotices.txt` are copied unchanged from the `onnxruntime/` folder of the official 1.31.1 wheel on PyPI (`onnxruntime-1.31.1-cp312-cp312-macosx_14_0_arm64.whl`, SHA-256 checked against PyPI). Update them with the runtime.
