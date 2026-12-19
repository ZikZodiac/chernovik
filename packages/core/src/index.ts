export type Entitlement = {
  plan: 'free' | 'pro';
  source: 'none' | 'local' | 'server';
  expiresAt?: number;
};

export interface EntitlementProvider {
  getEntitlement(): Promise<Entitlement>;
  subscribe(listener: (e: Entitlement) => void): () => void;
}

export class FreeEntitlementProvider implements EntitlementProvider {
  async getEntitlement(): Promise<Entitlement> {
    return { plan: 'free', source: 'none' };
  }

  subscribe(listener: (e: Entitlement) => void): () => void {
    listener({ plan: 'free', source: 'none' });
    return () => {};
  }
}
