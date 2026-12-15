// Small helpers for building objects from keys the user controls.
// Keys such as "__proto__" must become ordinary properties: assigning them with
// obj[key] = value would change the object's prototype instead.

/** Sets an own, enumerable property, whatever the key is. */
export function setOwn(target, key, value) {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
  return target
}

export const hasOwn = (target, key) => Object.prototype.hasOwnProperty.call(target, key)

export const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Sets obj[path[0]][path[1]]… = value, creating plain objects on the way.
 * Returns false (and changes nothing) when a step is already a non-object value
 * or the last key already holds an object.
 */
export function setPath(target, path, value) {
  let node = target
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i]
    if (!hasOwn(node, key)) setOwn(node, key, {})
    else if (!isPlainObject(node[key])) return false
    node = node[key]
  }
  const last = path[path.length - 1]
  if (hasOwn(node, last) && isPlainObject(node[last])) return false
  setOwn(node, last, value)
  return true
}
