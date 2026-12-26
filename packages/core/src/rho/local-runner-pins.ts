/**
 * The files of llama.cpp (ggml-org/llama.cpp, MIT) that OpenRho's own runner downloads: release v1.2.0, which is build
 * b13368. Size and SHA-256 are the ones GitHub lists for that release. A download that does not match is deleted.
 */
export const VERSION = "b13368"

export const FILES: Readonly<Record<string, { readonly bytes: number; readonly sha256: string }>> = {
  "llama-b13368-bin-macos-arm64.tar.gz": {
    bytes: 17629551,
    sha256: "615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c",
  },
  "llama-b13368-bin-ubuntu-x64.tar.gz": {
    bytes: 24501903,
    sha256: "20bc773e5520fd593df1cd7f51d9845f4b7e565296fbda940db739727358ba83",
  },
  "llama-b13368-bin-ubuntu-arm64.tar.gz": {
    bytes: 19904357,
    sha256: "d8d87879ea308f4f3e6bfcd2ed2b913e39da20d1da890958607be6aa51494580",
  },
  "llama-b13368-bin-ubuntu-vulkan-x64.tar.gz": {
    bytes: 29003767,
    sha256: "cf3808175fe69d93f2b5283a9585638603cb61a7b4e6bb7e03fc2f8994ebddd5",
  },
  "llama-b13368-bin-ubuntu-vulkan-arm64.tar.gz": {
    bytes: 24392530,
    sha256: "fc115b1915440b027e787cbeb323afca71c79f461ac3e264f0df744b0c4f31be",
  },
  "llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz": {
    bytes: 242645820,
    sha256: "ded84158a9ea5af84349398dee449a17ab266584a2aa77ddfd1cf8dd7729cf82",
  },
  "llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz": {
    bytes: 227579048,
    sha256: "5e02a5c20816617e12a1a80bccb28adb796effd60a277280bedece458d7f3ebd",
  },
  "llama-b13368-bin-ubuntu-cuda-13.5-arm64.tar.gz": {
    bytes: 222838975,
    sha256: "0fbf1afb636afa30ec80a8b9c2befd03c2a1e73d4fa9ebd3778fa2d69ff2242e",
  },
  "llama-b13368-bin-win-cpu-x64.zip": {
    bytes: 27446602,
    sha256: "6ddc1b22f4d41c191097cb1474e6ccc64d76f006c2b178cb04c61e64cddc103f",
  },
  "llama-b13368-bin-win-cpu-arm64.zip": {
    bytes: 15285060,
    sha256: "657c75770f99e64ad1be8714244af0889e68fa77cb12fc080867e497286c7598",
  },
  "llama-b13368-bin-win-vulkan-x64.zip": {
    bytes: 30696248,
    sha256: "77549767d85ad0fa04d8c5823394baad7b24ee032e2f444b065c65d51e125a07",
  },
  "llama-b13368-bin-win-vulkan-arm64.zip": {
    bytes: 18888251,
    sha256: "2ec662c8493b390b331fd7ac5162a7841f8c41555422f30767326817c0947400",
  },
  "llama-b13368-bin-win-cuda-12.4-x64.zip": {
    bytes: 389543210,
    sha256: "3295675782a69300436556f588fc56c3bd09200c6c9a259aca1114c0bcd56654",
  },
  "llama-b13368-bin-win-cuda-13.5-x64.zip": {
    bytes: 229711961,
    sha256: "587ec596e095bfdfa796197e47a8cd7116e580bf654d853f46fa5dd6e4efe70e",
  },
  "llama-b13368-bin-win-cuda-13.5-arm64.zip": {
    bytes: 216817086,
    sha256: "f3c6af15f4eedbeeb960a9c926150a4ef8585be1f25088a3e18315959ecfa53c",
  },
  "cudart-llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz": {
    bytes: 594379620,
    sha256: "c9bd3c9415eecbd5295e160845264d153e6715977be83b3469130d2900f5bc22",
  },
  "cudart-llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz": {
    bytes: 444080035,
    sha256: "23b3f4a151e762dc15690450a4504b6d0e32cce441a6b6fbe9ae9c5cb3cb875d",
  },
  "cudart-llama-b13368-bin-ubuntu-cuda-13.5-arm64.tar.gz": {
    bytes: 559874467,
    sha256: "256a0f9dd41147b7d6cee13a6f949b3d6a3500123a3b187695cec4566cb3257d",
  },
  "cudart-llama-bin-win-cuda-12.4-x64.zip": {
    bytes: 391443627,
    sha256: "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6",
  },
  "cudart-llama-bin-win-cuda-13.5-x64.zip": {
    bytes: 426314199,
    sha256: "c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba",
  },
  "cudart-llama-bin-win-cuda-13.5-arm64.zip": {
    bytes: 278821062,
    sha256: "f89e7b2457f627d052dd99f42205ddfd01964454809754cdc649cffc74320dca",
  },
}
