{
  description = "hasundue's system configuration";
  nixConfig = {
    extra-substituters = [ "https://cache.numtide.com" ];
    extra-trusted-public-keys = [ "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g=" ];
  };
  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixos-unstable";
    nixpkgs-master.url = "github:nixos/nixpkgs/master";
    nixpkgs-mcp-nixos.url = "github:nixos/nixpkgs?ref=d8a0e4a8091f";
    nixos-hardware = {
      url = "github:nixos/nixos-hardware";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-compat = {
      url = "github:nix-community/flake-compat";
      flake = false;
    };
    home-manager = {
      url = "github:nix-community/home-manager";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    nixos-wsl = {
      url = "github:nix-community/nixos-wsl";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.flake-compat.follows = "flake-compat";
    };
    stylix = {
      url = "github:nix-community/stylix";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.systems.follows = "systems";
    };
    agenix = {
      url = "github:ryantm/agenix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    firefox-addons = {
      url = "sourcehut:~rycee/nur-expressions?dir=pkgs/firefox-addons";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    models-dev = {
      url = "github:anomalyco/models.dev";
      flake = false;
    };
    kanagawa-bat = {
      url = "github:kanagawa-community/bat";
      flake = false;
    };
    kanagawa-delta = {
      url = "github:kanagawa-community/delta";
      flake = false;
    };
    mdroll = {
      url = "github:tokuhirom/mdroll/v0.4.2";
      flake = false;
    };
    git-hooks-nix = {
      url = "github:cachix/git-hooks.nix";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.flake-compat.follows = "flake-compat";
    };
    rpiv-mono = {
      url = "github:hasundue/rpiv-mono";
      flake = false;
    };
    mcp-servers-nix = {
      url = "github:natsukium/mcp-servers-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    python-validity = {
      url = "github:viktor-grunwaldt/t480-fingerprint-nixos";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    pyproject-build-systems = {
      url = "github:pyproject-nix/build-system-pkgs";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        pyproject-nix.follows = "pyproject-nix";
        uv2nix.follows = "uv2nix";
      };
    };
    pyproject-nix = {
      url = "github:pyproject-nix/pyproject.nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    systems.url = "github:nix-systems/default";
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    uv2nix = {
      url = "github:pyproject-nix/uv2nix";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        pyproject-nix.follows = "pyproject-nix";
      };
    };
    nvim = {
      url = "github:hasundue/nvim";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };
  outputs =
    {
      agenix,
      home-manager,
      mcp-servers-nix,
      nixpkgs,
      nixpkgs-master,
      nvim,
      self,
      stylix,
      ...
    }@inputs:
    let
      lib = nixpkgs.lib;
      overlays = [
        self.overlays.temporal # This must come first
        agenix.overlays.default
        nvim.overlays.default
      ]
      ++ (self.overlays |> lib.filterAttrs (n: v: n != "temporal") |> lib.attrValues);
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      pkgsFor = lib.genAttrs systems (
        system:
        import nixpkgs {
          inherit overlays system;
          config = {
            allowUnfree = true;
            # Zotero 10.x pins the now-EOL Firefox ESR 140 upstream (see
            # GECKO_VERSION in its app/config.sh). Zotero 11 moves to ESR 153;
            # drop this once nixpkgs ships a Zotero based on that.
            permittedInsecurePackages = [ "firefox-esr-140-bin-unwrapped-140.17.0esr" ];
          };
        }
        // self.packages.${system}
      );
      stateVersion = "26.11";
      metaConfig = system: {
        # Make sure to avoid evaluation of nixpkgs
        _module.args.pkgs = lib.mkForce pkgsFor.${system};
        _module.args.stateVersion = stateVersion;
        # Consumed by ./nixos/_overlays-compat.nix
        nix.nixPath = [ "nixos-config=${self.outPath}" ];
        nixpkgs.overlays = overlays;
      };
      nixosSystem =
        name:
        {
          system,
          modules ? [ ],
        }:
        lib.nixosSystem {
          inherit system;
          modules = [
            {
              home-manager.sharedModules = [
                { _module.args.stateVersion = stateVersion; }
                agenix.homeManagerModules.default
                mcp-servers-nix.homeManagerModules.default
              ];
            }
            (metaConfig system)
            home-manager.nixosModules.home-manager
            stylix.nixosModules.stylix
            ./configs/stylix.nix
          ]
          ++ modules;
        };
      username = "hasundue";
      homeConfig =
        {
          system,
          modules ? [ ],
        }:
        home-manager.lib.homeManagerConfiguration {
          pkgs = pkgsFor.${system};
          modules = [
            {
              home.homeDirectory = "/home/${username}";
            }
            (metaConfig system)
            agenix.homeManagerModules.default
            mcp-servers-nix.homeManagerModules.default
            stylix.homeModules.stylix
            ./configs/stylix.nix
            ./configs/home
          ]
          ++ modules;
        };
      forEachSystem = f: lib.genAttrs systems (system: f pkgsFor.${system});
    in
    {
      devShells = forEachSystem (
        pkgs:
        lib.mapAttrs' (
          name: _:
          lib.nameValuePair (lib.removeSuffix ".nix" name) (
            import ./shells/${name} {
              inherit pkgs;
              inherit (inputs) git-hooks-nix treefmt-nix;
            }
          )
        ) (builtins.readDir ./shells)
      );
      formatter = forEachSystem (pkgs: self.devShells.${pkgs.system}.default.treefmt);
      nixosConfigurations = lib.mapAttrs nixosSystem {
        # Thinkpad X1 Carbon 5th Gen
        x1carbon = {
          system = "x86_64-linux";
          modules = with inputs; [
            # nixos-hardware has no 5th-gen X1 Carbon profile; the X1 Extreme
            # module is the closest fit (thinkpad + cpu-intel + ssd).
            nixos-hardware.nixosModules.lenovo-thinkpad-x1-extreme
            python-validity.nixosModules."06cb-009a-fingerprint-sensor"
            ./configs/hosts/x1carbon
          ];
        };
        # NixOS-WSL on the Windows machine `higame`
        higame = {
          system = "x86_64-linux";
          modules = with inputs; [
            nixos-wsl.nixosModules.default
            ./configs/hosts/higame
          ];
        };
      };
      overlays = import ./overlays // {
        # Inputs exposed as-is under pkgs; mostly sources without nixpkgs packages.
        pristine = import ./overlays/pristine.nix {
          inherit (inputs)
            firefox-addons
            kanagawa-bat
            kanagawa-delta
            models-dev
            rpiv-mono
            ;
        };
        # Packages from a pinned nixpkgs revision until nixpkgs catches up.
        temporal = import ./overlays/temporal.nix {
          mcp-nixos = inputs.nixpkgs-mcp-nixos;
        };
      };
      packages = forEachSystem (pkgs: {
        zotero-mcp = pkgs.callPackage ./packages/zotero-mcp.nix {
          inherit (inputs)
            pyproject-build-systems
            pyproject-nix
            uv2nix
            ;
        };
        mdroll = pkgs.callPackage ./packages/mdroll.nix {
          mdrollSrc = inputs.mdroll;
        };
        pi-trial = pkgs.callPackage ./packages/pi-trial.nix {
          piConfig = import ./configs/home/pi/config.nix { inherit pkgs; };
          piAgentDir = ./configs/home/pi/agent;
          piExtensions = ./configs/home/pi/agent/extensions;
        };
        pre-commit-config = self.devShells.${pkgs.system}.default.configFile;
      });
      homeConfigurations =
        lib.mapAttrs' (hostname: v: homeConfig v |> lib.nameValuePair "${username}@${hostname}")
          {
            x1carbon = {
              system = "x86_64-linux";
              modules = [ ./configs/home/desktop ];
            };
            higame.system = "x86_64-linux";
          };
      apps = forEachSystem (
        pkgs:
        import ./apps {
          inherit
            pkgs
            username
            ;
        }
      );
      templates = {
        default = {
          path = ./templates/default;
          description = "A minimal Nix flake template";
        };
      };
    };
}
