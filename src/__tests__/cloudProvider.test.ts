import { GoogleDriveProvider, OneDriveProvider } from '../cloud/CloudProvider';

describe('CloudProvider configuration', () => {
  test('GoogleDriveProvider checks enabled + clientId', () => {
    const gd = new GoogleDriveProvider();
    expect(
      gd.isConfigured({
        provider: 'google_drive',
        enabled: true,
        wifiOnly: true,
        clientId: 'client-123',
        lastSyncedAt: null,
      })
    ).toBe(true);

    expect(
      gd.isConfigured({
        provider: 'google_drive',
        enabled: true,
        wifiOnly: true,
        clientId: '',
        lastSyncedAt: null,
      })
    ).toBe(false);
  });

  test('OneDriveProvider checks enabled + clientId', () => {
    const od = new OneDriveProvider();
    expect(
      od.isConfigured({
        provider: 'onedrive',
        enabled: true,
        wifiOnly: true,
        clientId: 'ms-client-456',
        lastSyncedAt: null,
      })
    ).toBe(true);
  });
});
