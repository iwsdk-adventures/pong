import {
  createSystem,
  PanelUI,
  PanelDocument,
  eq,
  VisibilityState,
  UIKitDocument,
  UIKit,
} from "@iwsdk/core";
import type { Signal } from "@preact/signals-core";

type Difficulty = "easy" | "medium" | "hard";

const ACTIVE_BG = "#66ddff";
const ACTIVE_FG = "#050814";
const INACTIVE_BG = "#0c1428";
const INACTIVE_FG = "#8cb4d8";
const INACTIVE_BORDER = "#1f304d";

export class PanelSystem extends createSystem({
  welcomePanel: {
    required: [PanelUI, PanelDocument],
    where: [eq(PanelUI, "config", "./ui/welcome.json")],
  },
}) {
  init() {
    this.queries.welcomePanel.subscribe("qualify", (entity) => {
      const document = PanelDocument.data.document[
        entity.index
      ] as UIKitDocument;
      if (!document) return;

      const scorePlayer = document.getElementById(
        "score-player",
      ) as UIKit.Text | null;
      const scoreAI = document.getElementById(
        "score-ai",
      ) as UIKit.Text | null;
      const xrButton = document.getElementById(
        "xr-button",
      ) as UIKit.Text | null;
      const diffButtons: Record<Difficulty, UIKit.Text | null> = {
        easy: document.getElementById("diff-easy") as UIKit.Text | null,
        medium: document.getElementById("diff-medium") as UIKit.Text | null,
        hard: document.getElementById("diff-hard") as UIKit.Text | null,
      };

      const playerScoreSig = this.globals.playerScore as
        | Signal<number>
        | undefined;
      const aiScoreSig = this.globals.aiScore as Signal<number> | undefined;
      const difficultySig = this.globals.aiDifficulty as
        | Signal<Difficulty>
        | undefined;

      if (playerScoreSig && scorePlayer) {
        scorePlayer.setProperties({ text: String(playerScoreSig.value) });
        this.cleanupFuncs.push(
          playerScoreSig.subscribe((v) =>
            scorePlayer.setProperties({ text: String(v) }),
          ),
        );
      }
      if (aiScoreSig && scoreAI) {
        scoreAI.setProperties({ text: String(aiScoreSig.value) });
        this.cleanupFuncs.push(
          aiScoreSig.subscribe((v) =>
            scoreAI.setProperties({ text: String(v) }),
          ),
        );
      }

      const paintDiffButtons = (active: Difficulty) => {
        (Object.keys(diffButtons) as Difficulty[]).forEach((key) => {
          const btn = diffButtons[key];
          if (!btn) return;
          if (key === active) {
            btn.setProperties({
              backgroundColor: ACTIVE_BG,
              color: ACTIVE_FG,
              borderColor: ACTIVE_BG,
            });
          } else {
            btn.setProperties({
              backgroundColor: INACTIVE_BG,
              color: INACTIVE_FG,
              borderColor: INACTIVE_BORDER,
            });
          }
        });
      };

      if (difficultySig) {
        paintDiffButtons(difficultySig.value);
        this.cleanupFuncs.push(
          difficultySig.subscribe((v) => paintDiffButtons(v)),
        );
      }

      (Object.keys(diffButtons) as Difficulty[]).forEach((key) => {
        const btn = diffButtons[key];
        if (!btn || !difficultySig) return;
        btn.addEventListener("click", () => {
          difficultySig.value = key;
        });
      });

      if (xrButton) {
        xrButton.addEventListener("click", () => {
          if (
            this.world.visibilityState.value === VisibilityState.NonImmersive
          ) {
            this.world.launchXR();
          } else {
            this.world.exitXR();
          }
        });
        this.cleanupFuncs.push(
          this.world.visibilityState.subscribe((visibilityState) => {
            const is2D = visibilityState === VisibilityState.NonImmersive;
            xrButton.setProperties({
              text: is2D ? "Enter XR" : "Exit to Browser",
            });
          }),
        );
      }
    });
  }
}
