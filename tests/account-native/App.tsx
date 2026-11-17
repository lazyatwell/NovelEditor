import { mount, View, Text, signal, Storage } from 'nsh';
import { Button } from 'nsh/base';
import { contentHash, localDevice, readSession, writeSession, transport } from '../../lib/account-platform.ts';
import { accountStorage } from '../../lib/storage.ts';
import { randomId, ApiError } from '../../lib/sync-api.ts';

function Probe() {
  const status = signal('ready');
  async function run() {
    try {
      const device = await localDevice(),
        user = randomId(),
        token = randomId() + randomId();
      const session = { user, username: 'fixture', device, session: randomId(), token };
      await writeSession(session);
      if ((await readSession())?.token !== token) throw new Error('session round trip');
      const blob = await Storage.getItem('novel-editor.session.dpapi.v1');
      if (!blob || blob.includes(token)) throw new Error('plaintext or missing DPAPI blob');
      const mine = accountStorage(user),
        other = accountStorage(randomId());
      await mine.write('独立测试稿');
      if ((await mine.read()) !== '独立测试稿' || (await other.read()) !== null)
        throw new Error('profile namespaces');
      if ((await contentHash('abc')) !== 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
        throw new Error('SHA-256');
      await writeSession(null);
      if ((await readSession()) !== null) throw new Error('clear');
      status.set('PASS');
    } catch (error) {
      status.set('FAIL ' + String(error));
    }
  }
  return (
    <View>
      <Button testID="tls" onPress={async () => {
        try {
          const api = transport();
          if (JSON.parse(await api('/v1/health')).protocol !== 1) throw new Error('health');
          await api('/v1/me');
          status.set('FAIL private route');
        } catch (error) {
          status.set(error instanceof ApiError && error.status === 401 ? 'TLS PASS' : 'FAIL ' + String(error));
        }
      }}><Text>验证生产连接</Text></Button>
      <Button testID="vault" onPress={() => void run()}>
        <Text>测试会话</Text>
      </Button>
      <Text>{status()}</Text>
    </View>
  );
}
mount(Probe);
