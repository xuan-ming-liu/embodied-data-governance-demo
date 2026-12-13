import { createEditGuard } from "./edit-guard.js";

function confirmDiscard() {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.innerHTML =
      "<h2>有未保存的修改</h2><p>离开会丢弃尚未保存的内容。</p><button data-stay>继续编辑</button><button data-leave>放弃修改并离开</button>";
    const finish = (result) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    dialog.querySelector("[data-stay]").onclick = () => finish(false);
    dialog.querySelector("[data-leave]").onclick = () => finish(true);
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(false);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Own draft baselines and leave protection; callers keep navigation and saving explicit. */
export function createDraftProtection(view, isBusy) {
  let forms = [];
  const baseline = new WeakMap();
  const formValues = (form) => [...new FormData(form)];
  const guard = createEditGuard({
    values: () => forms.map(formValues),
    confirmLeave: confirmDiscard,
  });
  window.addEventListener("beforeunload", (event) => {
    if (guard.dirty() || isBusy()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  return {
    reset() {
      forms = [];
      guard.reset();
    },
    track() {
      forms = [...view.querySelectorAll("form")];
      for (const form of forms)
        baseline.set(form, JSON.stringify(formValues(form)));
      guard.reset();
    },
    allowLeave: () => guard.allowLeave(),
    preserveOthers(submitted) {
      const changed = forms.some(
        (form) =>
          form !== submitted &&
          JSON.stringify(formValues(form)) !== baseline.get(form),
      );
      return !changed || confirmDiscard();
    },
  };
}
