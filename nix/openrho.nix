{
  lib,
  stdenvNoCC,
  callPackage,
  bun,
  nodejs,
  sysctl,
  makeBinaryWrapper,
  models-dev,
  ripgrep,
  wayland,
  installShellFiles,
  versionCheckHook,
  writableTmpDirAsHomeHook,
  node_modules ? callPackage ./node_modules.nix { },
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "openrho";
  inherit (node_modules) version src;
  inherit node_modules;

  nativeBuildInputs = [
    bun
    nodejs # for patchShebangs node_modules
    installShellFiles
    makeBinaryWrapper
    models-dev
    writableTmpDirAsHomeHook
  ];

  postPatch = ''
    # NOTE: Relax Bun version check to be a warning instead of an error
    substituteInPlace packages/script/src/index.ts \
      --replace-fail 'throw new Error(`This script requires bun@''${expectedBunVersionRange}' \
                     'console.warn(`Warning: This script requires bun@''${expectedBunVersionRange}'
  '';

  configurePhase = ''
    runHook preConfigure

    cp -R ${finalAttrs.node_modules}/. .
    patchShebangs node_modules
    patchShebangs packages/*/node_modules

    runHook postConfigure
  '';

  env.MODELS_DEV_API_JSON = "${models-dev}/dist/_api.json";
  env.OPENRHO_DISABLE_MODELS_FETCH = true;
  env.OPENRHO_VERSION = finalAttrs.version;
  env.OPENRHO_CHANNEL = "prod";
  env.NODE_OPTIONS = "--max-old-space-size=4096";

  buildPhase = ''
    runHook preBuild

    cd ./packages/cli
    bun --bun ./script/build.ts --single --skip-install --skip-ripgrep

    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    install -Dm755 dist/cli-*/bin/openrho $out/bin/openrho

    # OpenTUI dlopens Wayland for clipboard images.
    wrapProgram $out/bin/openrho \
      --prefix PATH : ${
        lib.makeBinPath (
          [
            ripgrep
          ]
          # bun runs sysctl to detect if running on rosetta2
          ++ lib.optional stdenvNoCC.hostPlatform.isDarwin sysctl
        )
      } ${lib.optionalString stdenvNoCC.hostPlatform.isLinux ''
        --prefix LD_LIBRARY_PATH : ${lib.makeLibraryPath [ wayland ]}
      ''}

    ln -s openrho $out/bin/openrho2

    runHook postInstall
  '';

  postInstall = lib.optionalString (stdenvNoCC.buildPlatform.canExecute stdenvNoCC.hostPlatform) ''
    # v2 dropped the `completion` subcommand; --completions is the global flag.
    # --completions also accepts sh, which emits the same script as bash.
    # staged to files, substitute below rejects anything that is not a regular file
    $out/bin/openrho --completions bash > openrho.bash
    $out/bin/openrho --completions zsh > _openrho
    $out/bin/openrho --completions fish > openrho.fish

    installShellCompletion --cmd openrho \
      --bash openrho.bash \
      --fish openrho.fish \
      --zsh _openrho

    # OPENRHO_CLI_NAME is a build-time define, so the openrho2 copies are
    # renamed rather than regenerated. --replace-fail is a global literal
    # substitution, so any lowercase openrho that later appears in a
    # description or help text ships as openrho2 in the openrho2 copy.
    substitute openrho.bash openrho2.bash --replace-fail openrho openrho2
    substitute _openrho _openrho2 --replace-fail openrho openrho2
    substitute openrho.fish openrho2.fish --replace-fail openrho openrho2

    installShellCompletion --cmd openrho2 \
      --bash openrho2.bash \
      --fish openrho2.fish \
      --zsh _openrho2
  '';

  nativeInstallCheckInputs = [
    versionCheckHook
    writableTmpDirAsHomeHook
  ];
  doInstallCheck = true;
  versionCheckKeepEnvironment = [ "HOME" "OPENRHO_DISABLE_MODELS_FETCH" ];
  versionCheckProgramArg = "--version";

  passthru = {
    env = finalAttrs.env;
  };

  meta = {
    description = "The open source coding agent";
    homepage = "https://rhobear.ai";
    license = lib.licenses.mit;
    mainProgram = "openrho";
    inherit (node_modules.meta) platforms;
  };
})
