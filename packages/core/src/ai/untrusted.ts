/** JSON encoding and escaped angle brackets keep source text from closing its data block. */
export function untrustedBlock(text: string): string {
  const encoded = JSON.stringify(text).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `<untrusted_data>\n${encoded}\n</untrusted_data>`;
}
