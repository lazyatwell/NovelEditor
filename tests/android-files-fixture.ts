/** Stand in for the private files handled by Android's workspace.file bridge. */
export function androidFiles(files: Map<string, string>, scope?: string) {
  return (request: unknown) => {
    const data = request as { scope?: string; operation: string; name: string; to: string; text: string };
    if (data.scope !== scope) throw new Error('account file scope');
    switch (data.operation) {
      case 'mkdir': return null;
      case 'list': return [...files.keys()];
      case 'read': return files.get(data.name) ?? null;
      case 'write': files.set(data.name, data.text); return null;
      case 'rename':
        files.set(data.to, files.get(data.name)!);
        files.delete(data.name);
        return null;
      case 'remove': files.delete(data.name); return null;
      default: throw new Error('unexpected file operation');
    }
  };
}
