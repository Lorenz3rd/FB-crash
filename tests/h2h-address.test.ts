import { describe, expect, it, vi } from 'vitest';

// A typical Windows PC: the Hyper-V/WSL switch is listed before the Wi-Fi adapter.
vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof import('node:os')>();
  const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null });
  return {
    ...os,
    networkInterfaces: () => ({
      'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
      'vEthernet (WSL (Hyper-V firewall))': [v4('172.27.160.1')],
      'VirtualBox Host-Only Network': [v4('192.168.56.1')],
      'Local Area Connection* 2': [v4('169.254.10.4')],
      'Wi-Fi': [v4('192.168.1.42')],
    }),
  };
});

const { lanAddresses } = await import('../server/h2h');

describe('Head-To-Head join address', () => {
  it('puts the Wi-Fi address first and virtual adapters last', () => {
    const list = lanAddresses();
    expect(list[0]).toBe('192.168.1.42');
    expect(list).not.toContain('127.0.0.1');
    expect(list).not.toContain('169.254.10.4');
    expect(list.slice(-2).sort()).toEqual(['172.27.160.1', '192.168.56.1']);
  });
});
