// Dual-view lessons reuse the live prompt, success state and Continue handler.
export function installCompactChallenge(studio) {
  const trigger = document.getElementById("sd-challenge-btn");
  const panel = document.getElementById("sd-challenge");
  const media = matchMedia("(max-width: 700px), (max-height: 500px) and (orientation: landscape)");
  const dialog = document.createElement("dialog");
  dialog.id = "sd-challenge-sheet";
  dialog.setAttribute("aria-label", "Challenge");
  dialog.setAttribute("aria-describedby", "sd-challenge-prompt");
  const back = document.createElement("button");
  back.type = "button";
  back.className = "sd-challenge-close";
  back.textContent = "Back to model";
  dialog.append(back);
  panel.before(dialog);
  const state = studio.state;
  studio.state = () => {
    const value = state();
    if (media.matches && !dialog.open) value.challenge.active = false;
    return value;
  };

  // The desktop trigger toggles a panel. The phone trigger opens a dialog.
  // A time-dependent model can refresh the old toggle on every frame.
  const toggle = new MutationObserver(() => {
    if (trigger.hasAttribute("aria-pressed")) trigger.removeAttribute("aria-pressed");
  });
  // Visibility is final only after the Director has evaluated the step.
  // Keep a deliberate dismissal through slider and time-driven updates.
  let dismissed = null;
  const sync = () => {
    if (media.matches) return;
    if (dismissed !== null) {
      if (state().step !== dismissed) dismissed = null;
      else if (!panel.hidden) panel.hidden = true;
    }
    trigger.setAttribute("aria-pressed", String(!panel.hidden));
  };
  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  const fit = () => {
    if (media.matches) {
      dialog.prepend(panel);
      trigger.removeAttribute("aria-pressed");
      trigger.setAttribute("aria-haspopup", "dialog");
      trigger.setAttribute("aria-controls", dialog.id);
      toggle.observe(trigger, { attributes: true, attributeFilter: ["aria-pressed"] });
    } else {
      toggle.disconnect();
      dialog.close();
      dialog.after(panel);
      trigger.removeAttribute("aria-haspopup");
      trigger.setAttribute("aria-controls", panel.id);
      sync();
    }
  };
  media.addEventListener("change", fit);
  if (media.matches) fit();
  else sync();

  // A real click can deliver the hidden-attribute observer between event
  // listeners. Release a previous dismissal before the Director toggles it.
  trigger.addEventListener("click", () => { dismissed = null; }, true);
  // The Director has already selected the next challenge, if necessary.
  trigger.addEventListener("click", () => {
    if (!media.matches) {
      dismissed = panel.hidden ? state().step : null;
      sync();
      return;
    }
    studio.pause();
    panel.hidden = false;
    dialog.showModal();
  });
  back.addEventListener("click", () => dialog.close());
  document.getElementById("sd-continue-btn").addEventListener("click", () => {
    if (panel.hidden && !media.matches) dismissed = state().step;
    dialog.close();
  });
  dialog.addEventListener("keydown", event => event.stopPropagation());
  window.addEventListener("hashchange", () => dialog.close());
}
