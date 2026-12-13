/** Compare current form values to the rendered baseline, including reverted edits. */
export function createEditGuard({ values, confirmLeave }) {
  let baseline = null;
  return {
    reset() {
      baseline = JSON.stringify(values());
    },
    dirty() {
      return baseline !== null && JSON.stringify(values()) !== baseline;
    },
    allowLeave() {
      return !this.dirty() || confirmLeave();
    },
  };
}
