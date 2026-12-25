/** Vercel refuses requests and responses over about 4.5 MB, so files travel in pieces, both ways. */
export const PIECE_BYTES = 4 * 1024 * 1024;
/** On every response with file bytes: how big the whole file is. */
export const FILE_SIZE_HEADER = "x-file-size";
