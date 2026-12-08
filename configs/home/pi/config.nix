# Declarative Pi configuration shared by the live Home Manager profile
# (./default.nix) and the `pi` flake app (../../../apps/default.nix).
#
# Kept as a separate module instead of reading
# `self.homeConfigurations."hasundue@<host>".config.programs.pi-coding-agent`
# in the app: both hosts evaluate `settings.extensions` to the same store
# snapshot, which would freeze the trial's extensions and defeat live edits
# from the checkout; a per-system app cannot pick the right per-host
# configuration without hardcoding a host; and the app would evaluate the
# whole Home Manager closure just to build. This file is a cheap, host-free
# function of `pkgs` and checkout-relative paths, consumed identically by the
# profile and the trial so the two cannot drift.
#
# `nix run .#pi` evaluates this file directly, so it stays free of Home
# Manager state: only `pkgs` and paths next to this file. Modules that extend
# `programs.pi-coding-agent.settings` elsewhere (for example
# ../../herdr/default.nix) shape the live profile only; a trial run starts from
# this file.
{ pkgs }:
{
  keybindings = {
    "$schema" = "https://pi.dev/schemas/keybindings.schema.json";
    "tui.select.up" = [
      "up"
      "ctrl+p"
    ];
    "tui.select.down" = [
      "down"
      "ctrl+n"
    ];
    "app.model.cycleForward" = [
      "shift+ctrl+p"
    ];
    "app.model.cycleBackward" = [
    ];
  };

  settings = {
    codemode.mode = "on"; # or "only" to hide the other tools
    # Skills that stay installed but hidden from discovery; a project opts in
    # from its .pi/settings.json:
    #   { "skills": ["~/.pi/agent/skills/pdf-tools", ...] }
    # Patterns resolve from the agent directory (~/.pi/agent).
    skills = [
      # Self-teaching sub-agent will own this
      "-skills/agent-skills"
      # Verifying something on screen is a per-task decision, so it is opt-in
      # instead of part of every session.
      "-skills/niri"
      # Research only: nothing needs them until a project reads papers.
      "-skills/pdf-tools"
      "-skills/zotero-pdf"
      # Abandoned
      "-skills/skiff"
    ];
    # Points at this checkout's copy. The live profile consumes the same value
    # through Home Manager, while the `pi` app replaces the store snapshot with the
    # working tree so extension edits need no rebuild.
    extensions = [
      "-builtin:llama.cpp"
      ./agent/extensions/session-namer
      ./agent/extensions/sleep-inhibitor
    ];
    packages = [
      {
        source = "npm:pi-web-access";
        extensions = [ ];
        skills = [ ];
      }
      {
        # TODO: use npm:pi-subagents instead once v0.91 is released
        source = "git:github.com/nicobailon/pi-subagents";
        skills = [ ];
        prompts = [ ];
      }
    ];
    subagents = {
      defaultProvider = "opencode-go";
      defaultModel = "hy4-flash";
      defaultThinking = "high";
      agentOverrides = {
        "claude-code".disabled = true;
        "claude-code-writer".disabled = true;
        "codex-exec".disabled = true;
        "codex-exec-writer".disabled = true;
        "cursor-agent".disabled = true;
        "cursor-agent-writer".disabled = true;
        # Override the default thinking of the bundled scout and researcher.
        scout.thinking = "high";
        researcher = {
          thinking = "high";
          subagentOnlyExtensions = [ "npm:pi-web-access" ];
        };
        # The other agents do not have default thinking values.
        "evidence-auditor".subagentOnlyExtensions = [ "npm:pi-web-access" ];
        worker.model = "deepseek-v4.1-flash";
        reviewer = {
          model = "muse-spark-1.3-contributor";
          thinking = "xhigh";
        };
        oracle.model = "minimax-m4";
      };
    };
  };

  # pi itself plus the PDF toolchain.
  #
  # Policy: use the CLI wherever a binary is enough; keep pure Python only for
  # table structure and reading-order control. pdf2image and pytesseract are not
  # included: both merely shell out to the binaries below.
  extraPackages = [
    # CLI: rendering, text extraction, OCR, structural edits
    pkgs.poppler-utils # pdftoppm, pdftotext, pdfimages, pdfunite, pdfseparate
    pkgs.tesseract # OCR (tsv / hocr output carries word coordinates)
    pkgs.qpdf # split, merge, rotate, encrypt, overlay, structural check
    # Pure Python (no subprocesses of their own): table cells and reading order
    (pkgs.python3.withPackages (ps: [
      ps.pypdf
      # Skip pdfplumber's install check. Its nativeCheckInputs pull
      # pandas-stubs -> pyiceberg -> geoarrow-pyarrow -> geopandas, and at the
      # nixpkgs revision pinned here geopandas' tests fail: shapely is fetched
      # without git metadata, so shapely.__version__ is "0+unknown" and
      # geopandas disables its >= 2.0 code paths. The runtime closure
      # (pdfminer-six, pillow, pypdfium2) is unaffected by the tests.
      #
      # doCheck, not doInstallCheck: mk-python-derivation derives
      # doInstallCheck from doCheck, and only a set doInstallCheck splices
      # nativeInstallCheckInputs into the derivation inputs.
      (ps.pdfplumber.overridePythonAttrs (_: {
        doCheck = false;
      }))
      # Not a PDF tool: pi bundles no tokenizer for its models, and a
      # character count is only good to a guess. The BPE file is fetched on
      # first use, so point TIKTOKEN_CACHE_DIR at a real directory to keep it.
      ps.tiktoken
    ]))
  ];
}
