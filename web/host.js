export function createHost() {
  return {
    async call(name, args) {
      if (name === 'files.save') {
        const url = URL.createObjectURL(new Blob([args.content], { type: args.mime }));
        const a = document.createElement('a');
        a.href = url; a.download = args.filename;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return args.filename;
      }
      if (name === 'files.open') {
        return new Promise((resolve, reject) => {
          const input = document.createElement('input');
          input.type = 'file'; input.accept = '.json,application/json'; input.style.display = 'none';
          input.addEventListener('cancel', () => { input.remove(); resolve(null); }, { once: true });
          input.addEventListener('change', async () => {
            try {
              const file = input.files?.[0];
              if (!file) { resolve(null); return; }
              if (file.size > 8 * 1024 * 1024) throw new Error('备份文件超过 8 MiB。');
              resolve(await file.text());
            } catch (error) { reject(error); }
            finally { input.remove(); }
          }, { once: true });
          document.body.append(input); input.click();
        });
      }
      throw new Error(`不支持的文件操作：${name}`);
    },
  };
}
