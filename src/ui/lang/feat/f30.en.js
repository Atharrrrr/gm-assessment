// FEAT-30: en texts (per-feature file; see i18n.js).
export default {
  'fx.title': 'Look of design {k}',
  'fx.note': 'Looks only. It does not change the floor area.',
  'fx.material': 'Wall material', 'fx.colour': 'Wall colour', 'fx.other': 'Other colour', 'fx.picker': 'Pick any wall colour',
  'fx.windows': 'How much of the wall is windows', 'fx.reset': 'Back to the default look',
  'fx.m.concrete': 'Concrete', 'fx.m.glass': 'Glass', 'fx.m.brick': 'Brick', 'fx.m.metal': 'Metal', 'fx.m.stone': 'Stone',
  'pe.edit': 'Edit layout', 'pe.done': 'Done editing',
  'pe.hint': 'Click a room to pick it. Drag it to move it, or drag the small squares to change its size. Arrow keys move it by 0.5 m, Shift + arrow keys change its size, Delete removes it, Esc leaves editing.',
  'pe.room': 'Room', 'pe.none': 'No room picked', 'pe.w': 'Width (m)', 'pe.d': 'Depth (m)', 'pe.set': 'Set size', 'pe.del': 'Delete',
  'pe.undo': 'Undo', 'pe.redo': 'Redo', 'pe.reset': 'Reset this floor', 'pe.addFrom': 'Add a space from the list', 'pe.custom': 'Or a name of your own', 'pe.area': 'Area (m²)', 'pe.add': 'Add',
  'pe.applies': 'Your changes apply to floor {f}.',
  'pe.err.out': 'That would put the room outside the plot. Nothing changed.', 'pe.err.overlap': 'That would overlap another room. Nothing changed.',
  'pe.err.narrow': 'A corridor cannot be narrower than 1.8 m here. Nothing changed.',
  'pe.err.core': 'The lifts and stairs must stay.', 'pe.err.other': 'That change did not work. Nothing changed.', 'pe.err.nospace': 'There is no free spot big enough on this floor.',
  'pe.stale': 'Some of your changes no longer fit the new layout. Use Reset this floor to start again.',
};
