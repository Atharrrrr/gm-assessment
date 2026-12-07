// FEAT-30: en texts (per-feature file; see i18n.js).
export default {
  'fx.title': 'Look of the building',
  'fx.note': 'Looks only. It does not change the floor area.',
  'fx.material': 'Wall material', 'fx.colour': 'Wall colour', 'fx.other': 'Other colour', 'fx.picker': 'Pick any wall colour',
  'fx.windows': 'How much of the wall is windows', 'fx.reset': 'Back to the default look',
  'fx.m.concrete': 'Concrete', 'fx.m.glass': 'Glass', 'fx.m.brick': 'Brick', 'fx.m.metal': 'Metal', 'fx.m.stone': 'Stone',
  'pe.title': 'Edit the rooms', 'pe.hint': 'Click any room on the plan to change it.', 'pe.applies': 'Floor {f}', 'pe.applies.many': 'Floors {f}: one change applies to all {n}',
  'pe.room': 'Room', 'pe.none': 'Pick a room', 'pe.use': 'Use this room as', 'pe.mine': 'Your own spaces', 'pe.other': 'Other', 'pe.own': 'Something else…', 'pe.own.ph': 'Name this room', 'pe.save': 'Save',
  'pe.wall': 'Wall next to {name}', 'pe.larger': 'Make this room larger', 'pe.smaller': 'Make this room smaller',
  'pe.split': 'Split into two rooms', 'pe.join': 'Join with', 'pe.join.b': 'Join', 'pe.swap': 'Swap places with', 'pe.swap.b': 'Swap',
  'pe.undo': 'Undo', 'pe.redo': 'Redo', 'pe.reset': 'Reset floor', 'pe.zoom': 'Zoom', 'pe.zin': 'Zoom in', 'pe.zout': 'Zoom out', 'pe.zfit': 'Show the whole floor',
  'pe.fixed.core': 'Lifts and stairs run through every floor and are needed for fire safety, so they stay where they are.', 'pe.fixed.corr': 'The corridor is the escape route to the stairs, so it stays where it is.',
  'pe.tot.floor': '{w} on this floor: {x}', 'pe.tot.all': '{w} in the building: {x}', 'pe.tot.use': 'Space you can use: {p}%', 'pe.tot.day': 'Rooms with daylight: {p}%',
  'pe.err.gone': 'That room is no longer on this floor.', 'pe.err.core': 'Lifts, stairs and the corridor must stay.', 'pe.err.split': 'A corner room or an inside room cannot be split here. Try joining or swapping it.', 'pe.err.small': 'That would leave a room too small to use. Nothing changed.',
  'pe.err.apart': 'Those rooms do not share a wall.', 'pe.err.other': 'That change did not work. Nothing changed.',
  'pe.stale': 'Some of your changes no longer fit the new plan. Use “Reset floor” to start again.',
};
