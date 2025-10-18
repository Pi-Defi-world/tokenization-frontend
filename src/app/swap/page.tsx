"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import StellarSdk from '@stellar/stellar-sdk';

type AssetType = 'native' | 'custom';

interface AccountBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

export default function Swap() {
  const SERVER_URL = "https://api.testnet.minepi.com";
  const NETWORK_PASSPHRASE = "Pi Testnet";

  const [formData, setFormData] = useState({
    sourceAssetType: 'native' as AssetType,
    sourceAssetCode: "",
    sourceAssetIssuer: "",
    destAssetType: 'custom' as AssetType,
    destAssetCode: "",
    destAssetIssuer: "",
    sendAmount: "10",
    minReceiveAmount: "90",
    secretKey: ""
  });
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validation
    if (formData.sourceAssetType === formData.destAssetType && 
        formData.sourceAssetCode === formData.destAssetCode &&
        formData.sourceAssetIssuer === formData.destAssetIssuer) {
      alert('Source and destination assets must be different');
      return;
    }

    if (formData.sourceAssetType === 'custom' && (!formData.sourceAssetCode || !formData.sourceAssetIssuer)) {
      alert('Please provide source asset code and issuer');
      return;
    }

    if (formData.destAssetType === 'custom' && (!formData.destAssetCode || !formData.destAssetIssuer)) {
      alert('Please provide destination asset code and issuer');
      return;
    }

    if (!formData.secretKey) {
      alert('Please provide your secret key');
      return;
    }
    
    setIsLoading(true);
    setResult(null);
    
    try {
      const server = new StellarSdk.Horizon.Server(SERVER_URL);
      const keypair = StellarSdk.Keypair.fromSecret(formData.secretKey);
      const account = await server.loadAccount(keypair.publicKey());
      
      // Create source asset
      const sourceAsset = formData.sourceAssetType === 'native' 
        ? StellarSdk.Asset.native()
        : new StellarSdk.Asset(formData.sourceAssetCode, formData.sourceAssetIssuer);
      
      // Create destination asset
      const destAsset = formData.destAssetType === 'native'
        ? StellarSdk.Asset.native()
        : new StellarSdk.Asset(formData.destAssetCode, formData.destAssetIssuer);

      const txOptions = {
        fee: (await server.fetchBaseFee()).toString(),
        networkPassphrase: NETWORK_PASSPHRASE
      };

      // Check if we need to establish trustline for destination asset
      let needsTrustline = false;
      if (formData.destAssetType === 'custom') {
        const hasBalance = account.balances.some((balance: AccountBalance) => 
          balance.asset_type !== 'native' &&
          balance.asset_type !== 'liquidity_pool_shares' &&
          balance.asset_code === formData.destAssetCode &&
          balance.asset_issuer === formData.destAssetIssuer
        );
        needsTrustline = !hasBalance;
      }

      const transactionBuilder = new StellarSdk.TransactionBuilder(account, txOptions);

      // Add trustline operation if needed
      if (needsTrustline) {
        setResult("🔗 Establishing trustline to destination asset...");
        transactionBuilder.addOperation(
          StellarSdk.Operation.changeTrust({
            asset: destAsset,
            limit: "1000000"
          })
        );
      }

      // Add path payment strict send operation
      transactionBuilder.addOperation(
        StellarSdk.Operation.pathPaymentStrictSend({
          sendAsset: sourceAsset,
          sendAmount: formData.sendAmount,
          destination: keypair.publicKey(),
          destAsset: destAsset,
          destMin: formData.minReceiveAmount,
          path: [] // Empty path lets Stellar find the best route through available pools
        })
      );

      const transaction = transactionBuilder.setTimeout(0).build();
      transaction.sign(keypair);
      
      setResult(needsTrustline 
        ? "🔗 Establishing trustline...\n💱 Executing swap..." 
        : "💱 Executing swap...");
      
      const swapResult = await server.submitTransaction(transaction);
      
      setResult(`✅ Swap successful!\n\nTransaction Hash: ${swapResult.hash}\n\n💰 Sent: ${formData.sendAmount} ${formData.sourceAssetType === 'native' ? 'Test-π' : formData.sourceAssetCode}\n\n🎯 You should receive at least ${formData.minReceiveAmount} ${formData.destAssetType === 'native' ? 'Test-π' : formData.destAssetCode}`);
      
    } catch (error: unknown) {
      console.error('Swap error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      setResult(`❌ Error executing swap: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      <div className="container mx-auto px-4 py-16">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-4xl font-bold text-gray-900 mb-4">
              💱 Swap Tokens
            </h1>
            <p className="text-gray-600">
              Swap tokens instantly through liquidity pools on Pi Network
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Token Swap</CardTitle>
              <CardDescription>
                Swap between assets using liquidity pools. The best route will be automatically selected.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
                <p className="text-sm text-blue-700">
                  <strong>Network:</strong> Pi Testnet ({SERVER_URL})
                </p>
              </div>

              <form onSubmit={handleSwap} className="space-y-6">
                {/* Source Asset */}
                <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <h3 className="font-semibold mb-3 text-gray-900">From (Source)</h3>
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="sourceAssetType">Asset Type</Label>
                      <select
                        id="sourceAssetType"
                        title="Select source asset type"
                        className="w-full mt-1 p-2 border rounded-md"
                        value={formData.sourceAssetType}
                        onChange={(e) => setFormData({...formData, sourceAssetType: e.target.value as AssetType})}
                      >
                        <option value="native">Native (Test-π)</option>
                        <option value="custom">Custom Asset</option>
                      </select>
                    </div>

                    {formData.sourceAssetType === 'custom' && (
                      <>
                        <div>
                          <Label htmlFor="sourceAssetCode">Asset Code</Label>
                          <Input
                            id="sourceAssetCode"
                            value={formData.sourceAssetCode}
                            onChange={(e) => setFormData({...formData, sourceAssetCode: e.target.value})}
                            placeholder="e.g., MEME"
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor="sourceAssetIssuer">Issuer Public Key</Label>
                          <Input
                            id="sourceAssetIssuer"
                            value={formData.sourceAssetIssuer}
                            onChange={(e) => setFormData({...formData, sourceAssetIssuer: e.target.value})}
                            placeholder="G..."
                            required
                          />
                        </div>
                      </>
                    )}

                    <div>
                      <Label htmlFor="sendAmount">Amount to Send</Label>
                      <Input
                        id="sendAmount"
                        type="number"
                        step="0.0000001"
                        value={formData.sendAmount}
                        onChange={(e) => setFormData({...formData, sendAmount: e.target.value})}
                        placeholder="10"
                        required
                      />
                    </div>
                  </div>
                </div>

                <div className="text-center">
                  <div className="inline-block p-2 bg-blue-100 rounded-full">
                    <svg className="w-6 h-6 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
                    </svg>
                  </div>
                </div>

                {/* Destination Asset */}
                <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <h3 className="font-semibold mb-3 text-gray-900">To (Destination)</h3>
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="destAssetType">Asset Type</Label>
                      <select
                        id="destAssetType"
                        title="Select destination asset type"
                        className="w-full mt-1 p-2 border rounded-md"
                        value={formData.destAssetType}
                        onChange={(e) => setFormData({...formData, destAssetType: e.target.value as AssetType})}
                      >
                        <option value="native">Native (Test-π)</option>
                        <option value="custom">Custom Asset</option>
                      </select>
                    </div>

                    {formData.destAssetType === 'custom' && (
                      <>
                        <div>
                          <Label htmlFor="destAssetCode">Asset Code</Label>
                          <Input
                            id="destAssetCode"
                            value={formData.destAssetCode}
                            onChange={(e) => setFormData({...formData, destAssetCode: e.target.value})}
                            placeholder="e.g., MEME"
                            required
                          />
                        </div>
                        <div>
                          <Label htmlFor="destAssetIssuer">Issuer Public Key</Label>
                          <Input
                            id="destAssetIssuer"
                            value={formData.destAssetIssuer}
                            onChange={(e) => setFormData({...formData, destAssetIssuer: e.target.value})}
                            placeholder="G..."
                            required
                          />
                        </div>
                      </>
                    )}

                    <div>
                      <Label htmlFor="minReceiveAmount">Minimum to Receive (Slippage Protection)</Label>
                      <Input
                        id="minReceiveAmount"
                        type="number"
                        step="0.0000001"
                        value={formData.minReceiveAmount}
                        onChange={(e) => setFormData({...formData, minReceiveAmount: e.target.value})}
                        placeholder="90"
                        required
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor="secretKey">Your Secret Key</Label>
                  <Input
                    id="secretKey"
                    type="password"
                    value={formData.secretKey}
                    onChange={(e) => setFormData({...formData, secretKey: e.target.value})}
                    placeholder="Enter your secret key"
                    required
                  />
                </div>

                <Button type="submit" className="w-full" disabled={isLoading}>
                  {isLoading ? 'Swapping...' : '💱 Swap Tokens'}
                </Button>
              </form>

              {result && (
                <div className="mt-6 p-4 bg-gray-100 rounded-lg">
                  <p className="text-sm whitespace-pre-wrap">{result}</p>
                </div>
              )}

              <div className="mt-6 text-center space-x-2">
                <Link href="/pool">
                  <Button className="border border-input bg-background hover:bg-accent hover:text-accent-foreground">View Pools</Button>
                </Link>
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

