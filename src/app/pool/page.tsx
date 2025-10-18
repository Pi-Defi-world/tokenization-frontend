"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import StellarSdk from '@stellar/stellar-sdk';

type TabType = 'create' | 'view';

interface PoolShareBalance {
  asset_type: string;
  liquidity_pool_id: string;
  balance: string;
}

interface AccountBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  liquidity_pool_id?: string;
  balance: string;
}

export default function Pool() {
  const SERVER_URL = "https://api.testnet.minepi.com";
  const NETWORK_PASSPHRASE = "Pi Testnet";

  const [activeTab, setActiveTab] = useState<TabType>('create');
  const [formData, setFormData] = useState({
    assetCode: "",
    issuerPublicKey: "",
    amountA: "40",
    amountB: "400",
    minPrice: "0.01",
    maxPrice: "100",
    secretKey: ""
  });
  const [viewPublicKey, setViewPublicKey] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [poolShares, setPoolShares] = useState<PoolShareBalance[]>([]);

  const handleCreatePool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.assetCode || !formData.issuerPublicKey || !formData.secretKey) {
      alert('Please fill in all required fields');
      return;
    }
    
    setIsLoading(true);
    setResult(null);
    
    try {
      const server = new StellarSdk.Horizon.Server(SERVER_URL);
      const keypair = StellarSdk.Keypair.fromSecret(formData.secretKey);
      const account = await server.loadAccount(keypair.publicKey());
      
      const customAsset = new StellarSdk.Asset(formData.assetCode, formData.issuerPublicKey);
      const testPi = StellarSdk.Asset.native();

      const txOptions = {
        fee: (await server.fetchBaseFee()).toString(),
        networkPassphrase: NETWORK_PASSPHRASE
      };

      // Create liquidity pool asset
      const liquidityPoolAsset = new StellarSdk.LiquidityPoolAsset(
        testPi,
        customAsset,
        StellarSdk.LiquidityPoolFeeV18
      );

      // Step 1: Establish trustline
      setResult("🔗 Step 1: Establishing trustline to liquidity pool...");
      const trustTransaction = new StellarSdk.TransactionBuilder(account, txOptions)
        .addOperation(
          StellarSdk.Operation.changeTrust({
            asset: liquidityPoolAsset,
          })
        )
        .setTimeout(0)
        .build();

      trustTransaction.sign(keypair);
      const trustResult = await server.submitTransaction(trustTransaction);
      
      // Get pool ID from account balances
      const accountReloaded = await server.loadAccount(keypair.publicKey());
      let poolId: string | null = null;
      
      for (const balance of accountReloaded.balances) {
        if (balance.asset_type === "liquidity_pool_shares") {
          poolId = balance.liquidity_pool_id;
          break;
        }
      }

      if (!poolId) {
        throw new Error("Could not find liquidity pool ID from account balances");
      }

      // Step 2: Deposit into pool
      setResult(`✅ Trustline established: ${trustResult.hash}\n\n💰 Step 2: Depositing into liquidity pool...`);
      
      const depositTransaction = new StellarSdk.TransactionBuilder(accountReloaded, txOptions)
        .addOperation(
          StellarSdk.Operation.liquidityPoolDeposit({
            liquidityPoolId: poolId,
            maxAmountA: formData.amountA,
            maxAmountB: formData.amountB,
            minPrice: formData.minPrice,
            maxPrice: formData.maxPrice,
          })
        )
        .setTimeout(0)
        .build();

      depositTransaction.sign(keypair);
      const depositResult = await server.submitTransaction(depositTransaction);
      
      setResult(`✅ Trustline established: ${trustResult.hash}\n✅ Pool funded: ${depositResult.hash}\n\n📊 Pool ID: ${poolId}\n\n🎉 Liquidity pool successfully created and funded!`);
      
    } catch (error: unknown) {
      console.error('Pool creation error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      setResult(`❌ Error creating pool: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleViewPools = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewPublicKey) {
      alert('Please enter a public key');
      return;
    }
    
    setIsLoading(true);
    setPoolShares([]);
    setResult(null);
    
    try {
      const server = new StellarSdk.Horizon.Server(SERVER_URL);
      const account = await server.loadAccount(viewPublicKey);
      
      const pools = account.balances.filter((balance: AccountBalance) => 
        balance.asset_type === "liquidity_pool_shares"
      ) as PoolShareBalance[];
      
      if (pools.length === 0) {
        setResult("No liquidity pool shares found for this account.");
      } else {
        setPoolShares(pools);
        setResult(`Found ${pools.length} liquidity pool share(s)`);
      }
      
    } catch (error: unknown) {
      console.error('View pools error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      setResult(`❌ Error loading account: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      <div className="container mx-auto px-4 py-16">
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-4xl font-bold text-gray-900 mb-4">
              🏊 Liquidity Pools
            </h1>
            <p className="text-gray-600">
              Create and manage liquidity pools on the Pi Network testnet
            </p>
          </div>

          <Card>
            <CardHeader>
              <div className="flex gap-2 mb-4">
                <Button
                  className={activeTab === 'create' ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-input bg-background hover:bg-accent hover:text-accent-foreground'}
                  onClick={() => setActiveTab('create')}
                >
                  ➕ Create Pool
                </Button>
                <Button
                  className={activeTab === 'view' ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-input bg-background hover:bg-accent hover:text-accent-foreground'}
                  onClick={() => setActiveTab('view')}
                >
                  👁️ View Pools
                </Button>
              </div>
              <CardTitle>{activeTab === 'create' ? 'Create Liquidity Pool' : 'View Pool Shares'}</CardTitle>
              <CardDescription>
                {activeTab === 'create' 
                  ? 'Create a new liquidity pool and fund it with assets'
                  : 'View existing liquidity pool shares for an account'
                }
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
                <p className="text-sm text-blue-700">
                  <strong>Network:</strong> Pi Testnet ({SERVER_URL})
                </p>
              </div>

              {activeTab === 'create' ? (
                <form onSubmit={handleCreatePool} className="space-y-6">
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="assetCode">Asset Code</Label>
                        <Input
                          id="assetCode"
                          value={formData.assetCode}
                          onChange={(e) => setFormData({...formData, assetCode: e.target.value})}
                          placeholder="e.g., MEME"
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="issuerPublicKey">Issuer Public Key</Label>
                        <Input
                          id="issuerPublicKey"
                          value={formData.issuerPublicKey}
                          onChange={(e) => setFormData({...formData, issuerPublicKey: e.target.value})}
                          placeholder="G..."
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="amountA">Amount A (Native Pi)</Label>
                        <Input
                          id="amountA"
                          type="number"
                          step="0.0000001"
                          value={formData.amountA}
                          onChange={(e) => setFormData({...formData, amountA: e.target.value})}
                          placeholder="40"
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="amountB">Amount B (Custom Asset)</Label>
                        <Input
                          id="amountB"
                          type="number"
                          step="0.0000001"
                          value={formData.amountB}
                          onChange={(e) => setFormData({...formData, amountB: e.target.value})}
                          placeholder="400"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="minPrice">Min Price</Label>
                        <Input
                          id="minPrice"
                          type="number"
                          step="0.00000001"
                          value={formData.minPrice}
                          onChange={(e) => setFormData({...formData, minPrice: e.target.value})}
                          placeholder="0.01"
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="maxPrice">Max Price</Label>
                        <Input
                          id="maxPrice"
                          type="number"
                          step="0.00000001"
                          value={formData.maxPrice}
                          onChange={(e) => setFormData({...formData, maxPrice: e.target.value})}
                          placeholder="100"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="secretKey">Distributor Secret Key</Label>
                      <Input
                        id="secretKey"
                        type="password"
                        value={formData.secretKey}
                        onChange={(e) => setFormData({...formData, secretKey: e.target.value})}
                        placeholder="Enter distributor secret key"
                        required
                      />
                    </div>
                  </div>

                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? 'Creating Pool...' : 'Create & Fund Pool'}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleViewPools} className="space-y-6">
                  <div>
                    <Label htmlFor="viewPublicKey">Account Public Key</Label>
                    <Input
                      id="viewPublicKey"
                      value={viewPublicKey}
                      onChange={(e) => setViewPublicKey(e.target.value)}
                      placeholder="G..."
                      required
                    />
                  </div>

                  <Button type="submit" className="w-full" disabled={isLoading}>
                    {isLoading ? 'Loading...' : 'View Pool Shares'}
                  </Button>

                  {poolShares.length > 0 && (
                    <div className="mt-6 space-y-4">
                      {poolShares.map((pool: PoolShareBalance, index: number) => (
                        <div key={index} className="p-4 bg-gray-100 rounded-lg">
                          <p className="text-sm font-semibold mb-2">Pool Share #{index + 1}</p>
                          <p className="text-xs break-all">
                            <strong>Pool ID:</strong> {pool.liquidity_pool_id}
                          </p>
                          <p className="text-xs mt-1">
                            <strong>Balance:</strong> {pool.balance}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </form>
              )}

              {result && (
                <div className="mt-6 p-4 bg-gray-100 rounded-lg">
                  <p className="text-sm whitespace-pre-wrap">{result}</p>
                </div>
              )}

              <div className="mt-6 text-center">
                <Link href="/">
                  <Button className="border border-input bg-background hover:bg-accent hover:text-accent-foreground">← Back to Home</Button>
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

