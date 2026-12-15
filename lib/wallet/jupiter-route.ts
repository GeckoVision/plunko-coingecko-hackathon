import { JUPITER_ROUTE_TYPES, type IdlType } from "./jupiter-route-types";

/**
 * Reads the arguments of a Jupiter v6 `shared_accounts_route` or `route` instruction from the
 * FRONT, the way the program's Anchor dispatch does: discriminator, (id u8 for shared), the
 * Borsh route plan, then in_amount u64, quoted_out_amount u64, slippage_bps u16,
 * platform_fee_bps u8.
 *
 * Anchor ignores bytes after the last argument, so a reader that takes the amounts from the
 * END of the data can be shown one set of numbers while the program acts on another. This
 * decoder returns the length it consumed and the caller refuses any data that is longer.
 * Every enum tag, bool and option byte must be a value the IDL allows; an unknown venue
 * variant is refused rather than guessed.
 */

export class JupiterRouteDecodeError extends Error {}

export type JupiterRouteArgs = {
  steps: number;
  inAmount: bigint;
  quotedOutAmount: bigint;
  slippageBps: number;
  platformFeeBps: number;
  /** Bytes the program reads, discriminator included. */
  length: number;
};

/** A route Plunko offers has a handful of steps; anything longer is refused. */
const MAX_ROUTE_STEPS = 8;
/** Bound for any other Borsh vec or bytes inside a step. */
const MAX_INNER_LENGTH = 64;

class Reader {
  offset: number;
  constructor(
    private readonly data: Uint8Array,
    offset: number,
  ) {
    this.offset = offset;
  }

  take(count: number): number {
    if (count < 0 || this.offset + count > this.data.length) {
      throw new JupiterRouteDecodeError("The route data ends before its layout does.");
    }
    const start = this.offset;
    this.offset += count;
    return start;
  }

  u8(): number {
    return this.data[this.take(1)];
  }

  u16(): number {
    const at = this.take(2);
    return this.data[at] | (this.data[at + 1] << 8);
  }

  u32(): number {
    const at = this.take(4);
    return new DataView(this.data.buffer, this.data.byteOffset + at, 4).getUint32(0, true);
  }

  u64(): bigint {
    const at = this.take(8);
    return new DataView(this.data.buffer, this.data.byteOffset + at, 8).getBigUint64(0, true);
  }
}

const FIXED: Record<string, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8, u128: 16, i128: 16, pubkey: 32 };

function skip(reader: Reader, type: IdlType, depth: number): void {
  if (depth > 8) throw new JupiterRouteDecodeError("The route data nests deeper than Plunko reads.");
  if (typeof type === "string") {
    if (type === "bool") {
      if (reader.u8() > 1) throw new JupiterRouteDecodeError("The route data has a bad boolean.");
      return;
    }
    if (type === "bytes") {
      const length = reader.u32();
      if (length > MAX_INNER_LENGTH) throw new JupiterRouteDecodeError("The route data carries more bytes than Plunko reads.");
      reader.take(length);
      return;
    }
    const size = FIXED[type];
    if (size === undefined) throw new JupiterRouteDecodeError(`The route data uses a type Plunko doesn't read (${type}).`);
    reader.take(size);
    return;
  }
  if ("option" in type) {
    const tag = reader.u8();
    if (tag > 1) throw new JupiterRouteDecodeError("The route data has a bad option tag.");
    if (tag === 1) skip(reader, type.option, depth + 1);
    return;
  }
  if ("vec" in type) {
    const length = reader.u32();
    if (length > MAX_INNER_LENGTH) throw new JupiterRouteDecodeError("The route data has a longer list than Plunko reads.");
    for (let index = 0; index < length; index += 1) skip(reader, type.vec, depth + 1);
    return;
  }
  if ("array" in type) {
    const [inner, count] = type.array;
    for (let index = 0; index < count; index += 1) skip(reader, inner, depth + 1);
    return;
  }
  const definition = JUPITER_ROUTE_TYPES[type.defined.name];
  if (!definition) throw new JupiterRouteDecodeError(`The route data uses a type Plunko doesn't know (${type.defined.name}).`);
  if (definition.kind === "struct") {
    for (const field of definition.fields) skip(reader, field.type, depth + 1);
    return;
  }
  const tag = reader.u8();
  const variant = definition.variants[tag];
  if (!variant) throw new JupiterRouteDecodeError("The route goes through a venue Plunko doesn't know.");
  for (const field of variant.fields ?? []) skip(reader, field.type, depth + 1);
}

/**
 * Decode from the front. `shared` adds the leading `id: u8` that shared_accounts_route
 * carries. Throws JupiterRouteDecodeError on anything malformed; does NOT check that the data
 * ends where the arguments end (the caller compares `length` with the data length).
 */
export function decodeJupiterRouteArgs(data: Uint8Array, shared: boolean): JupiterRouteArgs {
  const reader = new Reader(data, 8);
  if (shared) reader.u8();
  const steps = reader.u32();
  if (steps < 1 || steps > MAX_ROUTE_STEPS) throw new JupiterRouteDecodeError("The route has an unexpected number of steps.");
  for (let index = 0; index < steps; index += 1) skip(reader, { defined: { name: "RoutePlanStep" } }, 0);
  const inAmount = reader.u64();
  const quotedOutAmount = reader.u64();
  const slippageBps = reader.u16();
  const platformFeeBps = reader.u8();
  return { steps, inAmount, quotedOutAmount, slippageBps, platformFeeBps, length: reader.offset };
}
