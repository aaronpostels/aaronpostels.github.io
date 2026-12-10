// Standalone .wgsl shader loader (Node & Browser) and static WGSL validator for @artisan/render-core.
//
// Validates:
// - Non-empty source and terminated comments
// - Balanced delimiters (), {}, []
// - Entry point presence (@vertex / @fragment / @compute + @workgroup_size)
// - @group(G) @binding(B) extraction and collision detection
// - WGSL struct memory layout (size, alignment, padding, @align/@size constraints, uniform stride rules)
//
// All errors use Artisan's structured {code, cause, fix} contract.

                                 
               
                
              
                
                
 

export class WgslError extends Error {
           violation                ;

  constructor(diagnostic                ) {
    super(`${diagnostic.code}: ${diagnostic.cause}. ${diagnostic.fix}`);
    this.name = 'WgslError';
    this.violation = { ...diagnostic };
  }
}

                              
                         
                           
               
                              
               
               
 

                                 
                                           
               
               
                            
 

                                        
               
               
                 
               
                
                        
               
 

                                   
               
               
                
                         
                
               
                 
                                  
 

                                     
                              
                                
 

                                      
                
                              
 

                                       
              
                
                                
                          
                              
                           
 

                                  
                     
                              
 

function lineNumberAt(text        , offset        )         {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Strips WGSL line (//) and nested block comments (/* ... *\/) while preserving line numbers. */
function stripComments(source        )                                                           {
  const out           = [];
  let i = 0;
  let blockDepth = 0;
  let blockStartLine = 1;
  let line = 1;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (blockDepth === 0) {
      if (ch === '/' && next === '/') {
        out.push(' ', ' ');
        i += 2;
        while (i < source.length && source[i] !== '\n') {
          out.push(' ');
          i++;
        }
        continue;
      }
      if (ch === '/' && next === '*') {
        blockDepth = 1;
        blockStartLine = line;
        out.push(' ', ' ');
        i += 2;
        continue;
      }
      if (ch === '\n') line++;
      out.push(ch);
      i++;
    } else {
      if (ch === '/' && next === '*') {
        blockDepth++;
        out.push(' ', ' ');
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockDepth--;
        out.push(' ', ' ');
        i += 2;
      } else {
        if (ch === '\n') {
          line++;
          out.push('\n');
        } else {
          out.push(' ');
        }
        i++;
      }
    }
  }

  return {
    code: out.join(''),
    unterminatedCommentLine: blockDepth > 0 ? blockStartLine : null,
  };
}

function parseGroupOrBindingExpr(raw        )                         {
  const trimmed = raw.trim();
  if (/^#\{[^}]+\}$/.test(trimmed)) return trimmed;
  if (/^\d+[ui]?$/.test(trimmed)) return Number.parseInt(trimmed, 10);
  if (/^0x[0-9a-fA-F]+[ui]?$/.test(trimmed)) return Number.parseInt(trimmed, 16);
  return null;
}

/** Extracts every @group(G) @binding(B) var declaration from WGSL source. */
export function parseWgslBindings(source        )                {
  const { code } = stripComments(source);
  const bindings                = [];

  // Matches @group(...) @binding(...) or @binding(...) @group(...) followed by var<...>? name: type;
  const re =
    /@(group|binding)\s*\(([^)]*)\)\s*@(group|binding)\s*\(([^)]*)\)\s*var(?:\s*<([^>]*)>)?\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^;=]+);/g;

  for (const m of code.matchAll(re)) {
    const a1 = m[1];
    const v1 = m[2];
    const a2 = m[3];
    const v2 = m[4];
    if (a1 === a2) continue;
    const rawGroup = a1 === 'group' ? v1 : v2;
    const rawBinding = a1 === 'binding' ? v1 : v2;
    const group = parseGroupOrBindingExpr(rawGroup) ?? rawGroup.trim();
    const binding = parseGroupOrBindingExpr(rawBinding) ?? rawBinding.trim();
    const addressSpace = m[5] ? m[5].trim() : null;
    const name = m[6];
    const type = m[7].trim().replace(/\s+/g, ' ');
    const line = lineNumberAt(code, m.index ?? 0);
    bindings.push({ group, binding, name, addressSpace, type, line });
  }

  return bindings;
}

function roundUp(align        , value        )         {
  if (align <= 1) return value;
  return Math.ceil(value / align) * align;
}

function isPowerOfTwo(n        )          {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

                       
                
               
                     
                    
                           
                              
 

function splitTopLevelCommas(text        )           {
  const parts           = [];
  let angle = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '<') angle++;
    else if (ch === '>') angle = Math.max(0, angle - 1);
    else if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(0, brace - 1);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === ',' && angle === 0 && paren === 0 && brace === 0 && bracket === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function resolveTypeMetrics(
  rawType        ,
  aliases                     ,
  knownStructs                               ,
  depth = 0,
)                     {
  if (depth > 16) return null;
  const t = rawType.trim().replace(/\s+/g, '');
  if (aliases.has(t)) {
    return resolveTypeMetrics(aliases.get(t) , aliases, knownStructs, depth + 1);
  }

  // Scalar types
  if (t === 'f32' || t === 'i32' || t === 'u32' || t === 'atomic<u32>' || t === 'atomic<i32>') {
    return { align: 4, size: 4 };
  }
  if (t === 'f16') return { align: 2, size: 2 };
  if (t === 'bool') return { align: 4, size: 4 };

  // Shorthand vectors: vec2f, vec3u, vec4h, etc.
  const vecShort = /^vec([234])([fiuh])$/.exec(t);
  if (vecShort) {
    const n = Number(vecShort[1]);
    const elemSize = vecShort[2] === 'h' ? 2 : 4;
    const align = n === 2 ? elemSize * 2 : elemSize * 4;
    return { align, size: n * elemSize };
  }

  // Generic vectors: vec2<f32>, vec3<u32>, vec4<f16>, ...
  const vecGen = /^vec([234])<(.+)>$/.exec(t);
  if (vecGen) {
    const n = Number(vecGen[1]);
    const elem = resolveTypeMetrics(vecGen[2], aliases, knownStructs, depth + 1);
    if (!elem) return null;
    const align = n === 2 ? elem.size * 2 : elem.size * 4;
    return { align, size: n * elem.size };
  }

  // Shorthand matrices: mat4x4f, mat3x3h, etc.
  const matShort = /^mat([234])x([234])([fh])$/.exec(t);
  if (matShort) {
    const cols = Number(matShort[1]);
    const rows = Number(matShort[2]);
    const elemSize = matShort[3] === 'h' ? 2 : 4;
    const colAlign = rows === 2 ? elemSize * 2 : elemSize * 4;
    const colStride = roundUp(colAlign, rows * elemSize);
    return { align: colAlign, size: cols * colStride };
  }

  // Generic matrices: matCxR<T>
  const matGen = /^mat([234])x([234])<(.+)>$/.exec(t);
  if (matGen) {
    const cols = Number(matGen[1]);
    const rows = Number(matGen[2]);
    const elem = resolveTypeMetrics(matGen[3], aliases, knownStructs, depth + 1);
    if (!elem) return null;
    const colAlign = rows === 2 ? elem.size * 2 : elem.size * 4;
    const colStride = roundUp(colAlign, rows * elem.size);
    return { align: colAlign, size: cols * colStride };
  }

  // Arrays: array<ElemType, Count> or runtime-sized array<ElemType>
  if (t.startsWith('array<') && t.endsWith('>')) {
    const inner = t.slice(6, -1);
    const args = splitTopLevelCommas(inner).map((s) => s.trim());
    const elem = resolveTypeMetrics(args[0], aliases, knownStructs, depth + 1);
    if (!elem) return null;
    const stride = roundUp(elem.align, elem.size);
    if (args.length === 1) {
      return { align: elem.align, size: 0, isArray: true, isRuntimeArray: true, arrayElementStride: stride };
    }
    const countMatch = /^(\d+)[ui]?$/.exec(args[1]);
    const count = countMatch ? Number.parseInt(countMatch[1], 10) : NaN;
    if (!Number.isInteger(count) || count <= 0) return null;
    return {
      align: elem.align,
      size: count * stride,
      isArray: true,
      isRuntimeArray: false,
      arrayElementStride: stride,
    };
  }

  // Known user-defined structs
  const structLayout = knownStructs.get(t);
  if (structLayout) {
    return { align: structLayout.align, size: structLayout.size, isStruct: true };
  }

  return null;
}

/**
 * Parses WGSL struct declarations, computes WGSL byte offsets/sizes/alignments/strides, and
 * reports layout diagnostics (invalid @align/@size, uniform array stride not multiple of 16, etc.).
 */
export function checkStructLayout(source        , file         )                     {
  const { code } = stripComments(source);
  const diagnostics                   = [];
  const structs                     = [];
  const knownStructs = new Map                          ();

  // Collect WGSL `alias Name = Type;` declarations.
  const aliases = new Map                ();
  for (const m of code.matchAll(/\balias\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/g)) {
    aliases.set(m[1], m[2].trim());
  }

  // Detect which structs are referenced in var<uniform> bindings.
  const uniformTypes = new Set        ();
  const bindings = parseWgslBindings(source);
  for (const b of bindings) {
    if (b.addressSpace && b.addressSpace.split(',')[0].trim() === 'uniform') {
      uniformTypes.add(b.type.replace(/\s+/g, ''));
    }
  }

  // Scan top-level `struct Name { ... }` blocks.
  const structHeaderRe = /\bstruct\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g;
  for (const m of code.matchAll(structHeaderRe)) {
    const structName = m[1];
    const openIdx = (m.index ?? 0) + m[0].length - 1;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openIdx; i < code.length; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx < 0) continue;

    const structLine = lineNumberAt(code, m.index ?? 0);
    const body = code.slice(openIdx + 1, closeIdx);
    const rawMembers = splitTopLevelCommas(body)
      .map((part) => part.trim())
      .filter((part) => part.length > 0);

    const usedAsUniform = uniformTypes.has(structName);
    let isIO = false;
    let offset = 0;
    let maxAlign = 1;
    const fields                          = [];

    let searchCursor = openIdx + 1;
    for (const rawMember of rawMembers) {
      const memberPos = code.indexOf(rawMember, searchCursor);
      const memberLine = lineNumberAt(code, memberPos >= 0 ? memberPos : openIdx);
      if (memberPos >= 0) searchCursor = memberPos + rawMember.length;

      if (/@(?:builtin|location|interpolate)\b/.test(rawMember)) {
        isIO = true;
      }

      // Extract optional @align(N) and @size(N) attributes.
      let explicitAlign                = null;
      let explicitSize                = null;
      const alignMatch = /@align\s*\(\s*([^)]+)\s*\)/.exec(rawMember);
      if (alignMatch) explicitAlign = Number.parseInt(alignMatch[1].trim(), 10);
      const sizeMatch = /@size\s*\(\s*([^)]+)\s*\)/.exec(rawMember);
      if (sizeMatch) explicitSize = Number.parseInt(sizeMatch[1].trim(), 10);

      // Strip leading attributes `@foo(...)` or `@foo` to get `fieldName : fieldType`.
      const withoutAttrs = rawMember.replace(/@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*/g, '').trim();
      const colonIdx = withoutAttrs.indexOf(':');
      if (colonIdx < 0) continue;

      const fieldName = withoutAttrs.slice(0, colonIdx).trim();
      const fieldType = withoutAttrs.slice(colonIdx + 1).trim();
      const metrics = resolveTypeMetrics(fieldType, aliases, knownStructs);

      const naturalAlign = metrics?.align ?? 4;
      const naturalSize = metrics?.size ?? 4;

      let fieldAlign = naturalAlign;
      if (explicitAlign !== null) {
        if (!isPowerOfTwo(explicitAlign) || explicitAlign < naturalAlign) {
          diagnostics.push({
            code: 'wgsl_struct_align',
            file,
            line: memberLine,
            cause: `struct "${structName}.${fieldName}" has invalid @align(${explicitAlign}) (natural alignment is ${naturalAlign})`,
            fix: `Use a power-of-two @align(N) where N >= ${naturalAlign}.`,
          });
        } else {
          fieldAlign = explicitAlign;
        }
      }

      let fieldSize = naturalSize;
      if (explicitSize !== null) {
        if (!Number.isInteger(explicitSize) || explicitSize < naturalSize) {
          diagnostics.push({
            code: 'wgsl_struct_size',
            file,
            line: memberLine,
            cause: `struct "${structName}.${fieldName}" has invalid @size(${explicitSize}) smaller than natural size ${naturalSize}`,
            fix: `Set @size(N) to at least ${naturalSize} or remove the attribute.`,
          });
        } else {
          fieldSize = explicitSize;
        }
      }

      // Enforce WGSL uniform address space rules on host-shareable uniform structs.
      if (usedAsUniform && metrics) {
        if (metrics.isRuntimeArray) {
          diagnostics.push({
            code: 'wgsl_uniform_runtime_array',
            file,
            line: memberLine,
            cause: `uniform struct "${structName}.${fieldName}" cannot contain runtime-sized array "${fieldType}"`,
            fix: 'Use a fixed-size array<T, N> in uniform buffers or move the binding to var<storage, read>.',
          });
        } else if (metrics.isArray && metrics.arrayElementStride !== undefined && metrics.arrayElementStride % 16 !== 0) {
          diagnostics.push({
            code: 'wgsl_uniform_array_stride',
            file,
            line: memberLine,
            cause: `uniform struct "${structName}.${fieldName}" array "${fieldType}" has element stride ${metrics.arrayElementStride} bytes (must be a multiple of 16 in uniform address space)`,
            fix: 'Pack array elements into vec4<f32> / 16-byte aligned structs or use var<storage, read>.',
          });
        }
        if (metrics.isStruct) {
          const reqAlign = roundUp(16, fieldAlign);
          const aligned = roundUp(fieldAlign, offset);
          if (aligned % reqAlign !== 0) {
            diagnostics.push({
              code: 'wgsl_uniform_struct_align',
              file,
              line: memberLine,
              cause: `uniform struct member "${structName}.${fieldName}" (nested struct) sits at offset ${aligned}, which is not 16-byte aligned`,
              fix: `Add @align(16) or pad preceding fields so "${fieldName}" starts at a multiple of ${reqAlign} bytes.`,
            });
          }
          fieldAlign = Math.max(fieldAlign, reqAlign);
        }
      }

      const alignedOffset = roundUp(fieldAlign, offset);
      const paddingBefore = alignedOffset - offset;
      fields.push({
        name: fieldName,
        type: fieldType,
        offset: alignedOffset,
        size: fieldSize,
        align: fieldAlign,
        paddingBefore,
        line: memberLine,
      });

      offset = alignedOffset + fieldSize;
      if (fieldAlign > maxAlign) maxAlign = fieldAlign;
    }

    const totalSize = roundUp(maxAlign, offset);
    const layout                   = {
      name: structName,
      line: structLine,
      isIO,
      usedAsUniform,
      align: maxAlign,
      size: totalSize,
      stride: totalSize,
      fields,
    };
    structs.push(layout);
    knownStructs.set(structName, layout);
  }

  return { structs, diagnostics };
}

/**
 * Statically validates a standalone WGSL shader module and returns structured {code, cause, fix} errors.
 */
export function validateWgsl(source        , options                      = {})                       {
  const { file, requireEntryPoint = true } = options;
  const errors                   = [];

  if (typeof source !== 'string' || source.trim().length === 0) {
    errors.push({
      code: 'wgsl_empty_source',
      file,
      line: 1,
      cause: 'WGSL shader source is empty',
      fix: 'Provide valid WGSL source code with at least one shader entry point.',
    });
    return { ok: false, file, entryPoints: [], bindings: [], structs: [], errors };
  }

  const { code, unterminatedCommentLine } = stripComments(source);
  if (unterminatedCommentLine !== null) {
    errors.push({
      code: 'wgsl_unterminated_comment',
      file,
      line: unterminatedCommentLine,
      cause: `unterminated block comment starting at line ${unterminatedCommentLine}`,
      fix: 'Close every /* block comment with a matching */.',
    });
  }

  // 1. Balanced delimiters (), {}, []
  const stack                                      = [];
  const matching                         = { ')': '(', '}': '{', ']': '[' };
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '(' || ch === '{' || ch === '[') {
      stack.push({ ch, line: lineNumberAt(code, i) });
    } else if (ch === ')' || ch === '}' || ch === ']') {
      const line = lineNumberAt(code, i);
      const top = stack.pop();
      if (!top) {
        errors.push({
          code: 'wgsl_unbalanced_delimiter',
          file,
          line,
          cause: `unexpected closing "${ch}" with no matching "${matching[ch]}" at line ${line}`,
          fix: `Remove the extra "${ch}" or add the missing opening "${matching[ch]}".`,
        });
      } else if (top.ch !== matching[ch]) {
        errors.push({
          code: 'wgsl_unbalanced_delimiter',
          file,
          line,
          cause: `mismatched delimiter "${ch}" at line ${line}; expected closing match for "${top.ch}" opened at line ${top.line}`,
          fix: `Match "${top.ch}" (line ${top.line}) with its corresponding closing delimiter.`,
        });
      }
    }
  }
  for (const unclosed of stack) {
    errors.push({
      code: 'wgsl_unbalanced_delimiter',
      file,
      line: unclosed.line,
      cause: `unclosed "${unclosed.ch}" opened at line ${unclosed.line}`,
      fix: `Add the missing closing delimiter for "${unclosed.ch}" opened at line ${unclosed.line}.`,
    });
  }

  // 2. Entry point presence (@vertex, @fragment, @compute)
  const entryPoints                   = [];
  const entryRe = /((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  for (const m of code.matchAll(entryRe)) {
    const attrs = m[1];
    const fnName = m[2];
    const stageMatch = /@(vertex|fragment|compute)\b/.exec(attrs);
    if (!stageMatch) continue;
    const stage = stageMatch[1]                                     ;
    const hasWorkgroupSize = /@workgroup_size\s*\([^)]+\)/.test(attrs);
    const line = lineNumberAt(code, m.index ?? 0);
    entryPoints.push({ stage, name: fnName, line, hasWorkgroupSize });

    if (stage === 'compute' && !hasWorkgroupSize) {
      errors.push({
        code: 'wgsl_missing_workgroup_size',
        file,
        line,
        cause: `@compute entry point "${fnName}" is missing @workgroup_size(...)`,
        fix: `Add @workgroup_size(64) (or appropriate dimensions) on "${fnName}".`,
      });
    }
  }

  if (requireEntryPoint && entryPoints.length === 0) {
    errors.push({
      code: 'wgsl_missing_entry_point',
      file,
      line: 1,
      cause: 'WGSL shader declares no @vertex, @fragment, or @compute entry point',
      fix: 'Add a @vertex, @fragment, or @compute entry point function, or pass requireEntryPoint: false for shared library snippets.',
    });
  }

  const seenEntryNames = new Map                ();
  for (const ep of entryPoints) {
    const prev = seenEntryNames.get(ep.name);
    if (prev !== undefined) {
      errors.push({
        code: 'wgsl_duplicate_entry_point',
        file,
        line: ep.line,
        cause: `duplicate entry point name "${ep.name}" (first declared at line ${prev})`,
        fix: `Rename one of the "${ep.name}" entry points so every entry point in the module is unique.`,
      });
    } else {
      seenEntryNames.set(ep.name, ep.line);
    }
  }

  // 3. @group/@binding validation & collision checks
  const bindings = parseWgslBindings(source);
  const seenBindings = new Map                     ();
  for (const b of bindings) {
    if (typeof b.group === 'number' && (!Number.isInteger(b.group) || b.group < 0)) {
      errors.push({
        code: 'wgsl_invalid_binding',
        file,
        line: b.line,
        cause: `variable "${b.name}" has invalid @group(${b.group})`,
        fix: 'Use a non-negative integer for @group(...).',
      });
    }
    if (typeof b.binding === 'number' && (!Number.isInteger(b.binding) || b.binding < 0)) {
      errors.push({
        code: 'wgsl_invalid_binding',
        file,
        line: b.line,
        cause: `variable "${b.name}" has invalid @binding(${b.binding})`,
        fix: 'Use a non-negative integer for @binding(...).',
      });
    }
    const key = `${b.group}:${b.binding}`;
    const existing = seenBindings.get(key);
    if (existing) {
      errors.push({
        code: 'wgsl_binding_collision',
        file,
        line: b.line,
        cause: `@group(${b.group}) @binding(${b.binding}) is declared on both "${existing.name}" (line ${existing.line}) and "${b.name}" (line ${b.line})`,
        fix: `Assign a distinct @binding index within @group(${b.group}) for "${b.name}".`,
      });
    } else {
      seenBindings.set(key, b);
    }
  }

  // 4. Struct stride / alignment checks
  const { structs, diagnostics: structDiagnostics } = checkStructLayout(source, file);
  errors.push(...structDiagnostics);

  return {
    ok: errors.length === 0,
    file,
    entryPoints,
    bindings,
    structs,
    errors,
  };
}

function isNodeRuntime()          {
  return typeof process !== 'undefined' && Boolean(process.versions?.node);
}

const INCLUDE_RE = /^[ \t]*#include[ \t]+"([^"]+)"[ \t]*$/gm;

async function readWgslRaw(sourceUrlOrPath              )                                                               {
  const label = sourceUrlOrPath instanceof URL ? sourceUrlOrPath.href : sourceUrlOrPath;
  const isHttp =
    (sourceUrlOrPath instanceof URL && (sourceUrlOrPath.protocol === 'http:' || sourceUrlOrPath.protocol === 'https:')) ||
    (typeof sourceUrlOrPath === 'string' && /^https?:\/\//i.test(sourceUrlOrPath));

  if (isNodeRuntime() && !isHttp) {
    try {
      const fs = await import('node:fs/promises');
      const urlMod = await import('node:url');
      const pathMod = await import('node:path');
      const filePath =
        sourceUrlOrPath instanceof URL
          ? urlMod.fileURLToPath(sourceUrlOrPath)
          : sourceUrlOrPath.startsWith('file://')
            ? urlMod.fileURLToPath(sourceUrlOrPath)
            : pathMod.resolve(sourceUrlOrPath);
      const text = await fs.readFile(filePath, 'utf8');
      return { text, base: urlMod.pathToFileURL(filePath), label };
    } catch (err) {
      throw new WgslError({
        code: 'wgsl_load_failed',
        file: label,
        cause: `failed to read WGSL file "${label}": ${(err         ).message}`,
        fix: 'Verify the .wgsl file path exists and is readable.',
      });
    }
  } else {
    if (typeof fetch !== 'function') {
      throw new WgslError({
        code: 'wgsl_load_failed',
        file: label,
        cause: `cannot fetch "${label}" because global fetch is unavailable`,
        fix: 'Run in a WebGPU-capable browser or Node 20+ environment.',
      });
    }
    const res = await fetch(sourceUrlOrPath);
    if (!res.ok) {
      throw new WgslError({
        code: 'wgsl_load_failed',
        file: label,
        cause: `HTTP ${res.status} while loading WGSL shader "${label}"`,
        fix: 'Ensure the shader asset URL is served by the dev server or bundle.',
      });
    }
    const base = sourceUrlOrPath instanceof URL ? sourceUrlOrPath : new URL(sourceUrlOrPath, (globalThis                                    ).location?.href ?? 'http://localhost/');
    return { text: await res.text(), base, label };
  }
}

/** Recursively resolves `#include "relative/path.wgsl"` directives (async, Node & Browser). */
export async function resolveWgslIncludes(
  source        ,
  baseUrlOrPath              ,
  stack              = new Set(),
)                  {
  const normalized = source.replace(/\r\n/g, '\n');
  if (!normalized.includes('#include')) return normalized;
  const baseUrl =
    baseUrlOrPath instanceof URL
      ? baseUrlOrPath
      : /^https?:\/\/|^file:\/\//i.test(baseUrlOrPath)
        ? new URL(baseUrlOrPath)
        : (await import('node:url')).pathToFileURL((await import('node:path')).resolve(baseUrlOrPath));
  const selfKey = baseUrl.href;
  const nextStack = new Set(stack);
  nextStack.add(selfKey);

  const lines = normalized.split('\n');
  const out           = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]*#include[ \t]+"([^"]+)"[ \t]*$/.exec(lines[i]);
    if (!m) {
      out.push(lines[i]);
      continue;
    }
    const rel = m[1];
    const targetUrl = new URL(rel, baseUrl);
    if (nextStack.has(targetUrl.href)) {
      throw new WgslError({
        code: 'wgsl_include_cycle',
        file: selfKey,
        line: i + 1,
        cause: `circular WGSL #include "${rel}" (${targetUrl.href})`,
        fix: 'Remove the recursive #include cycle between WGSL library files.',
      });
    }
    let included                                      ;
    try {
      included = await readWgslRaw(targetUrl);
    } catch (err) {
      throw new WgslError({
        code: 'wgsl_include_missing',
        file: selfKey,
        line: i + 1,
        cause: `failed to resolve WGSL #include "${rel}": ${(err         ).message}`,
        fix: `Check that "${rel}" exists relative to ${selfKey}.`,
      });
    }
    const resolved = await resolveWgslIncludes(included.text, included.base, nextStack);
    out.push(resolved);
  }
  return out.join('\n');
}

/** Synchronously resolves `#include "relative/path.wgsl"` directives (Node only). */
export function resolveWgslIncludesSync(
  source        ,
  filePathOrUrl              ,
  stack              = new Set(),
)         {
  const normalized = source.replace(/\r\n/g, '\n');
  if (!normalized.includes('#include')) return normalized;
  const getBuiltin = (process                                                             ).getBuiltinModule;
  if (!isNodeRuntime() || typeof getBuiltin !== 'function') {
    throw new WgslError({
      code: 'wgsl_load_failed',
      file: String(filePathOrUrl),
      cause: 'resolveWgslIncludesSync is only available in Node.js 22+ runtimes',
      fix: 'Use async loadWgsl() in browser environments.',
    });
  }
  const fs = getBuiltin('node:fs')                                                        ;
  const pathMod = getBuiltin('node:path')                                                                           ;
  const urlMod = getBuiltin('node:url')                                                  ;

  const absPath =
    filePathOrUrl instanceof URL
      ? urlMod.fileURLToPath(filePathOrUrl)
      : filePathOrUrl.startsWith('file://')
        ? urlMod.fileURLToPath(filePathOrUrl)
        : pathMod.resolve(filePathOrUrl);

  const nextStack = new Set(stack);
  nextStack.add(absPath);

  const lines = normalized.split('\n');
  const out           = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]*#include[ \t]+"([^"]+)"[ \t]*$/.exec(lines[i]);
    if (!m) {
      out.push(lines[i]);
      continue;
    }
    const rel = m[1];
    const targetPath = pathMod.resolve(pathMod.dirname(absPath), rel);
    if (nextStack.has(targetPath)) {
      throw new WgslError({
        code: 'wgsl_include_cycle',
        file: absPath,
        line: i + 1,
        cause: `circular WGSL #include "${rel}" (${targetPath})`,
        fix: 'Remove the recursive #include cycle between WGSL library files.',
      });
    }
    let text        ;
    try {
      text = fs.readFileSync(targetPath, 'utf8');
    } catch (err) {
      throw new WgslError({
        code: 'wgsl_include_missing',
        file: absPath,
        line: i + 1,
        cause: `failed to resolve WGSL #include "${rel}": ${(err         ).message}`,
        fix: `Check that "${rel}" exists relative to ${absPath}.`,
      });
    }
    out.push(resolveWgslIncludesSync(text, targetPath, nextStack));
  }
  return out.join('\n');
}

/**
 * Loads a standalone `.wgsl` file in either Node (fs) or Browser (fetch), resolving any `#include "..."` directives.
 * Optionally validates the resolved shader on load and throws WgslError on validation failure.
 */
export async function loadWgsl(sourceUrlOrPath              , options                  = {})                  {
  const { text: raw, base, label } = await readWgslRaw(sourceUrlOrPath);
  const text = await resolveWgslIncludes(raw, base);
  if (options.validate) {
    const report = validateWgsl(text, { file: label, requireEntryPoint: options.requireEntryPoint });
    if (!report.ok) throw new WgslError(report.errors[0]);
  }
  return text;
}

/** Synchronous Node-only `.wgsl` loader (uses process.getBuiltinModule to remain browser-bundle safe). */
export function loadWgslSync(sourceUrlOrPath              , options                  = {})         {
  const label = sourceUrlOrPath instanceof URL ? sourceUrlOrPath.href : sourceUrlOrPath;
  const getBuiltin = (process                                                             ).getBuiltinModule;
  if (!isNodeRuntime() || typeof getBuiltin !== 'function') {
    throw new WgslError({
      code: 'wgsl_load_failed',
      file: label,
      cause: 'loadWgslSync is only available in Node.js 22+ runtimes',
      fix: 'Use async loadWgsl() in browser environments.',
    });
  }
  const fs = getBuiltin('node:fs')                                                        ;
  const urlMod = getBuiltin('node:url')                                                  ;
  let filePath        ;
  let raw        ;
  try {
    filePath =
      sourceUrlOrPath instanceof URL
        ? urlMod.fileURLToPath(sourceUrlOrPath)
        : sourceUrlOrPath.startsWith('file://')
          ? urlMod.fileURLToPath(sourceUrlOrPath)
          : sourceUrlOrPath;
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new WgslError({
      code: 'wgsl_load_failed',
      file: label,
      cause: `failed to read WGSL file "${label}": ${(err         ).message}`,
      fix: 'Verify the .wgsl file path exists and is readable.',
    });
  }
  const text = resolveWgslIncludesSync(raw, filePath);
  if (options.validate) {
    const report = validateWgsl(text, { file: label, requireEntryPoint: options.requireEntryPoint });
    if (!report.ok) throw new WgslError(report.errors[0]);
  }
  return text;
}
