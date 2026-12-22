// The JSON Schema of a .3dparam recipe, GENERATED from the tables the reader uses (recipe.js), so the two cannot drift apart. It describes the shape
// (keys, kinds, ranges); the reader remains the authority for expressions (any number may be an expression string) and for what a combination means.
import { EXPECTS, MAX_ASSEMBLY_INSTANCES, MAX_ASSEMBLY_PAIRS, MAX_FIT_GAP, FIELDS, FEATURE_TYPES, MODIFIER_TYPES, EDGE_RULES, SHELL_OPEN, ENGINES, PARAM_UNITS, MAX_FEATURES, MAX_INSTANCES, MAX_POINTS, ROOT_KEYS, VERSION, FORMAT } from '../editor/src/recipe.js'
import { MAX_EXPR_LENGTH } from '../editor/src/expr.js'

const num = { description: `a number in mm, or an expression (text of at most ${MAX_EXPR_LENGTH} characters) using parameter names, + - * / % ^, ( ), pi, sin cos tan (degrees), sqrt abs round floor ceil min max hypot`, oneOf: [{ type: 'number' }, { type: 'string', maxLength: MAX_EXPR_LENGTH }] }
const vec = (n) => ({ type: 'array', items: num, minItems: n, maxItems: n })
const profile = {
  description: 'a 2D outline; every kind may carry "offset" (mm, negative = inward)',
  oneOf: [
    { type: 'object', required: ['kind', 'w', 'h'], additionalProperties: false, properties: { kind: { const: 'rect' }, w: num, h: num, r: num, offset: num } },
    { type: 'object', required: ['kind', 'd'], additionalProperties: false, properties: { kind: { const: 'circle' }, d: num, segments: num, offset: num } },
    { type: 'object', required: ['kind', 'length', 'width'], additionalProperties: false, properties: { kind: { const: 'slot' }, length: num, width: num, offset: num } },
    { type: 'object', required: ['kind', 'n', 'd'], additionalProperties: false, properties: { kind: { const: 'ngon' }, n: num, d: num, offset: num } },
    { type: 'object', required: ['kind', 'points'], additionalProperties: false, properties: { kind: { const: 'polygon' }, points: { type: 'array', items: vec(2), minItems: 3, maxItems: MAX_POINTS }, offset: num } }
  ]
}
const edges = { description: 'which edges: a rule or a list of rules (only sharp edges are taken)', oneOf: [{ enum: EDGE_RULES }, { type: 'array', items: { enum: EDGE_RULES }, minItems: 1, maxItems: 8 }] }
const FIELD_SCHEMAS = {
  size: vec(3), d: num, h: num, d2: num, segments: num, profile, angle: num, depth: { oneOf: [{ const: 'through' }, num] }, z: num,
  counterbore: { type: 'object', required: ['d', 'depth'], additionalProperties: false, properties: { d: num, depth: num } },
  countersink: { type: 'object', required: ['d'], additionalProperties: false, properties: { d: num, angle: num } },
  radius: num, size: vec(3), edges, thickness: num, open: { enum: SHELL_OPEN }
}
const REQUIRED = { box: ['size'], cylinder: ['d', 'h'], sphere: ['d'], extrude: ['profile', 'h'], revolve: ['profile'], hole: ['d'], fillet: ['radius'], chamfer: ['size'], shell: ['thickness'] }

export function recipeSchema() {
  const feature = (type) => {
    const props = { type: { const: type }, name: { type: 'string', maxLength: 120 }, part: { type: 'string', minLength: 1, maxLength: 60, description: 'steps with the same part name build one separate body; the first step of each part must add material' } }
    if (!MODIFIER_TYPES.includes(type)) {
      Object.assign(props, {
        op: type === 'hole' ? { const: 'cut', description: 'a hole always cuts; leave "op" out' } : { enum: ['add', 'cut', 'intersect'], default: 'add' },
        at: vec(3), rotate: vec(3), positions: { type: 'array', items: vec(2), maxItems: MAX_INSTANCES }, mirror: { enum: ['x', 'y', 'z'] },
        pattern: { oneOf: [{ type: 'object', required: ['kind'], additionalProperties: false, properties: { kind: { const: 'linear' }, n: { type: 'array', items: num, minItems: 2, maxItems: 2 }, d: vec(2) } }, { type: 'object', required: ['kind', 'n'], additionalProperties: false, properties: { kind: { const: 'circular' }, n: num, angle: num, center: vec(2) } }] }
      })
    }
    for (const f of FIELDS[type]) props[f] = f === 'size' && type === 'chamfer' ? num : FIELD_SCHEMAS[f]
    return { type: 'object', required: ['type', ...REQUIRED[type]], additionalProperties: false, properties: props }
  }
  const label = { oneOf: [{ type: 'string', maxLength: 80 }, { type: 'object', description: 'one text per language', additionalProperties: { type: 'string', maxLength: 80 }, propertyNames: { pattern: '^[a-z]{2}$' }, maxProperties: 8 }] }
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: '3D Modeler recipe (.3dparam)',
    type: 'object',
    required: ['format', 'version', 'features'],
    additionalProperties: false,
    properties: {
      format: { const: FORMAT },
      version: { const: VERSION },
      unit: { const: 'mm' },
      name: { type: 'string', maxLength: 120 },
      engine: { enum: ENGINES, default: 'auto', description: 'auto: the precise kernel only when a fillet, chamfer or shell step needs it' },
      params: { type: 'object', propertyNames: { pattern: '^[A-Za-z_][A-Za-z0-9_]{0,63}$', not: { enum: ['__proto__', 'constructor', 'prototype'] } }, maxProperties: 200, additionalProperties: { oneOf: [num, { type: 'object', required: ['value'], additionalProperties: false, properties: { value: num, label, min: { type: 'number' }, max: { type: 'number' }, unit: { enum: PARAM_UNITS } } }] } },
      features: { type: 'array', minItems: 1, maxItems: MAX_FEATURES, items: { oneOf: FEATURE_TYPES.map(feature) } },
      print: { type: 'object', additionalProperties: false, properties: { minWall: { type: 'number', minimum: 0, maximum: 20 }, density: { type: 'number', exclusiveMinimum: 0, maximum: 30 }, material: { type: 'string', maxLength: 40 }, overhang: { type: 'number', minimum: 10, maximum: 80, description: 'degrees from the vertical beyond which a downward face is reported as an overhang (default 45)' } } },
      assembly: {
        type: 'object',
        required: ['instances'],
        additionalProperties: false,
        description: 'where the parts sit when they are put together, and which fit is wanted; the features and the exported files keep the print layout',
        properties: {
          instances: {
            type: 'array', minItems: 1, maxItems: MAX_ASSEMBLY_INSTANCES,
            items: {
              type: 'object', required: ['id'], additionalProperties: false,
              properties: {
                id: { type: 'string', minLength: 1, maxLength: 60, description: 'a unique name; one part may have several instances' },
                part: { type: 'string', minLength: 1, maxLength: 60, description: 'the "part" name of the steps; left out for the steps without a part name' },
                from: { ...vec(3), description: 'a point of the part in the print layout (default 0, 0, 0)' },
                at: { ...vec(3), description: 'where that point goes in the assembly (default 0, 0, 0)' },
                rotate: { ...vec(3), description: 'degrees around that point: x, then y, then z' }
              }
            }
          },
          pairs: {
            type: 'array', maxItems: MAX_ASSEMBLY_PAIRS,
            items: {
              type: 'object', required: ['a', 'b', 'expect'], additionalProperties: false,
              properties: {
                a: { type: 'string', description: 'the id of an instance' },
                b: { type: 'string', description: 'the id of another instance' },
                expect: { enum: EXPECTS, description: 'a pair that is not listed may touch but not overlap' },
                min: { ...num, description: `gap only: mm, 0 to ${MAX_FIT_GAP}` },
                max: { ...num, description: `gap only: mm, 0 to ${MAX_FIT_GAP}` }
              }
            }
          }
        }
      }
    },
    $comment: `top-level keys: ${ROOT_KEYS.join(', ')}. The first feature must add material (not a hole, not a modifier). Z is up; the base of a box or cylinder stands on z = 0, centred in x and y.`
  }
}
