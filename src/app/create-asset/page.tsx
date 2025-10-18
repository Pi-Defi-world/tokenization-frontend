"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import * as StellarSdk from "@stellar/stellar-sdk";

// Environment configuration (normally from .env.local)
const STELLAR_CONFIG = {
  serverUrl: "https://api.testnet.minepi.com",
  networkPassphrase: "Pi Testnet",
  transactions: {
    timeout: 30
  }
};

interface CreateAssetForm {
  assetCode: string;
  issuerSecret: string;
  distributorSecret: string;
  initialAmount: string;
}

export default function CreateAssetPage() {
  const [form, setForm] = useState<CreateAssetForm>({
    assetCode: "",
    issuerSecret: "",
    distributorSecret: "",
    initialAmount: ""
  });

  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const updateForm = (field: keyof CreateAssetForm, value: string) => {
    setForm(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const validateForm = () => {
    const required = [
      form.assetCode,
      form.issuerSecret,
      form.distributorSecret,
      form.initialAmount
    ];
    
    return required.every(field => field && field.trim() !== '');
  };

  // Helper function to delay execution
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  // Retry function with exponential backoff for rate limiting
  const retryWithBackoff = async (fn: () => Promise<any>, retries = 3, delayMs = 1000) => {
    for (let i = 0; i < retries; i++) {
      try {
        return await fn();
      } catch (error: any) {
        const isRateLimit = error.message?.includes('429') || error.message?.includes('rate');
        const isLastAttempt = i === retries - 1;
        
        if (isRateLimit && !isLastAttempt) {
          console.log(`Rate limited, retrying in ${delayMs}ms... (attempt ${i + 1}/${retries})`);
          await delay(delayMs);
          delayMs *= 2; // Exponential backoff
        } else {
          throw error;
        }
      }
    }
  };

  const checkAccountExists = async (publicKey: string, server: any) => {
    try {
      const account = await retryWithBackoff(() => server.loadAccount(publicKey));
      const nativeBalance = account.balances.find((balance: any) => balance.asset_type === 'native');
      return {
        exists: true,
        balance: nativeBalance ? parseFloat(nativeBalance.balance) : 0,
        assetName: 'Test-π'
      };
    } catch (error: any) {
      return {
        exists: false,
        balance: 0,
        assetName: 'Test-π',
        error: error.message
      };
    }
  };

  const executeCreateAsset = async () => {
    if (!validateForm()) {
      setError('Please fill in all required fields.');
      return;
    }
    
    setIsLoading(true);
    setError(null);
    setResult(null);
    
    try {
      // Destructure Stellar SDK components (matching TypeScript version)
      const { Horizon, Asset, TransactionBuilder, Operation, Keypair } = StellarSdk;
      
      // Initialize Stellar server connection
      const server = new Horizon.Server(STELLAR_CONFIG.serverUrl);
      
      // Create keypairs (exactly like 2_createAsset.js lines 15-16)
      const issuingKeys = Keypair.fromSecret(form.issuerSecret);
      const distributorKeys = Keypair.fromSecret(form.distributorSecret);

      // Check if derived accounts exist and are funded
      const issuerPublicKey = issuingKeys.publicKey();
      const distributorPublicKey = distributorKeys.publicKey();
      
      const issuerCheck = await checkAccountExists(issuerPublicKey, server);
      const distributorCheck = await checkAccountExists(distributorPublicKey, server);
      
      if (!issuerCheck.exists) {
        throw new Error(`Issuer account ${issuerPublicKey.substring(0, 8)}... does not exist or is not funded`);
      }
      
      if (!distributorCheck.exists) {
        throw new Error(`Distributor account ${distributorPublicKey.substring(0, 8)}... does not exist or is not funded`);
      }
      
      if (issuerCheck.balance < 1) {
        throw new Error(`Issuer account has insufficient ${issuerCheck.assetName} balance (${issuerCheck.balance} ${issuerCheck.assetName}). Need at least 1 ${issuerCheck.assetName} for transaction fees.`);
      }

      // Validate initial amount
      const amount = parseFloat(form.initialAmount);
      if (isNaN(amount) || amount <= 0) {
        throw new Error(`Invalid initial amount: ${form.initialAmount}. Must be a positive number.`);
      }

      // Load issuer account (exactly like 2_createAsset.js line 24)
      const account = await server.loadAccount(issuingKeys.publicKey());
      
      // Define custom token (exactly like 2_createAsset.js line 22)
      const asset = new Asset(form.assetCode, issuingKeys.publicKey());

      // Get base fee with retry logic for rate limiting
      const baseFee = await retryWithBackoff(() => server.fetchBaseFee());

      // Build transaction to send tokens from Issuer → Distributor
      const tx = new TransactionBuilder(account, {
        fee: baseFee.toString(),
        networkPassphrase: STELLAR_CONFIG.networkPassphrase
      })
        .addOperation(
          Operation.payment({
            destination: distributorKeys.publicKey(), // Exactly like 2_createAsset.js line 33
            asset,
            amount: form.initialAmount
          })
        )
        .setTimeout(STELLAR_CONFIG.transactions.timeout)
        .build();

      console.log("Transaction built:", {
        source: tx.source,
        fee: tx.fee,
        sequence: tx.sequence,
        operations: tx.operations.length
      });

      // Sign with Issuer's secret
      tx.sign(issuingKeys);
      console.log("Transaction signed successfully");

      // Submit to Pi Testnet with retry logic
      const res = await retryWithBackoff(() => server.submitTransaction(tx));
      
      setResult({
        success: true,
        hash: res.hash,
        message: "✅ Asset issued successfully!"
      });
      
    } catch (error: any) {
      console.error("CreateAsset failed:", error);
      console.error("Full error response:", JSON.stringify(error.response?.data, null, 2));
      
      // Parse Stellar-specific error details
      let errorMessage = "❌ CreateAsset failed: ";
      
      // Check for rate limiting or network errors
      if (error.message?.includes('Network Error') || error.message?.includes('429')) {
        errorMessage += "Rate limit exceeded. The Pi testnet API is limiting requests.\n\n";
        errorMessage += "Solutions:\n";
        errorMessage += "• Wait a few minutes before trying again\n";
        errorMessage += "• The system will automatically retry with delays\n";
        errorMessage += "• Check your network connection";
        setError(errorMessage);
        return;
      }
      
      if (error.response?.data) {
        const errorData = error.response.data;
        
        if (errorData.extras?.result_codes?.transaction) {
          const resultCode = errorData.extras.result_codes.transaction;
          
          switch (resultCode) {
            case "tx_bad_auth":
              errorMessage += "Authentication failed. Please check:\n";
              errorMessage += "• Account exists and is funded with Test-π\n";
              errorMessage += "• Secret key is correct\n";
              errorMessage += "• Account has enough Test-π for transaction fees";
              break;
            case "tx_insufficient_fee":
              errorMessage += "Insufficient fee. The account doesn't have enough Test-π for the transaction fee.";
              break;
            case "tx_no_source_account":
              errorMessage += "Source account not found. The issuer account doesn't exist.";
              break;
            default:
              errorMessage += `Transaction failed with code: ${resultCode}`;
          }
          
          // Check for operation-specific errors
          if (errorData.extras?.result_codes?.operations) {
            const opErrors = errorData.extras.result_codes.operations;
            errorMessage += `\n\nOperation errors: ${opErrors.join(', ')}`;
            
            if (opErrors.includes('op_no_trust')) {
              errorMessage += "\n\n⚠️ The distributor account doesn't have a trust line for this asset. Please run 'Change Trust' first!";
            }
            if (opErrors.includes('op_underfunded')) {
              errorMessage += "\n\n⚠️ The issuer account doesn't have enough balance to create this amount of tokens.";
            }
          }
        } else if (errorData.detail) {
          errorMessage += errorData.detail;
        } else {
          errorMessage += errorData.message || "Unknown error";
        }
      } else {
        errorMessage += error.message || "Unknown error occurred";
      }
      
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-primary">
      <div className="container mx-auto px-4 py-16">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-8">
            <div className="flex justify-between items-center mb-4">
              <div></div>
              <ThemeToggle />
            </div>
            <h1 className="text-4xl font-bold text-gradient mb-4">
              🪙 Create Asset Operation
            </h1>
            <p className="text-secondary text-lg">
              Issue tokens from issuer to distributor (replicating 2_createAsset.js)
            </p>
          </div>

          <div className="grid lg:grid-cols-2 gap-8">
            {/* Configuration Panel */}
            <Card className="card-primary">
              <CardHeader className="card-header-primary">
                <CardTitle className="text-xl">⚙️ Configuration</CardTitle>
                <CardDescription className="text-primary-100">
                  Configure your asset creation parameters. All fields are required.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Network Configuration Display */}
                <div className="section-network">
                  <h3 className="text-lg font-semibold text-info flex items-center gap-2">
                    🌐 Network Settings
                  </h3>
                  <div className="p-4 bg-info-50 rounded-lg border border-info-200">
                    <p className="text-sm text-info-700">
                      <strong>Server:</strong> {STELLAR_CONFIG.serverUrl}
                    </p>
                    <p className="text-sm text-info-700">
                      <strong>Network:</strong> {STELLAR_CONFIG.networkPassphrase}
                    </p>
                    <p className="text-xs text-info-600 mt-2">
                      These settings are configured from environment variables
                    </p>
                  </div>
                </div>

                {/* Asset Configuration */}
                <div className="section-asset">
                  <h3 className="text-lg font-semibold text-success flex items-center gap-2">
                    🪙 Asset Settings
                  </h3>
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="assetCode">Asset Code</Label>
                      <Input
                        id="assetCode"
                        value={form.assetCode}
                        onChange={(e) => updateForm('assetCode', e.target.value)}
                        placeholder="e.g., MYTOKEN, BBC, USDC"
                        required
                      />
                    </div>
                    <div>
                      <Label htmlFor="initialAmount">Initial Amount to Issue</Label>
                      <Input
                        id="initialAmount"
                        type="number"
                        value={form.initialAmount}
                        onChange={(e) => updateForm('initialAmount', e.target.value)}
                        placeholder="e.g., 100000"
                        required
                      />
                      <p className="text-xs text-success-600 mt-1">
                        This is the initial supply of tokens to create
                      </p>
                    </div>
                  </div>
                </div>

                {/* Issuer Account */}
                <div className="section-issuer">
                  <h3 className="text-lg font-semibold text-warning flex items-center gap-2">
                    🏦 Issuer Account
                  </h3>
                  <p className="text-sm text-warning-700 mb-4">
                    The account that creates and issues the token.
                    <br />
                    <span className="text-xs text-warning-600">
                      ⚠️ This account must exist and have at least 1 Test-π for transaction fees.
                    </span>
                  </p>
                  <div className="space-y-3 p-4 bg-white/50 rounded-lg border border-warning-200">
                    <div>
                      <Label htmlFor="issuerSecret">Issuer Secret Key</Label>
                      <Input
                        id="issuerSecret"
                        type="password"
                        value={form.issuerSecret}
                        onChange={(e) => updateForm('issuerSecret', e.target.value)}
                        placeholder="Enter issuer secret key (starts with S)"
                      />
                      <p className="text-xs text-warning-600 mt-1">
                        The public key will be derived from the secret key
                      </p>
                    </div>
                  </div>
                </div>

                {/* Distributor Account */}
                <div className="section-distributor">
                  <h3 className="text-lg font-semibold text-primary flex items-center gap-2">
                    📤 Distributor Account
                  </h3>
                  <p className="text-sm text-primary-700 mb-4">
                    The account that will receive the tokens.
                    <br />
                    <span className="text-xs text-primary-600">
                      ⚠️ This account must have a trust line set up for the asset (run Change Trust first).
                    </span>
                  </p>
                  <div className="space-y-3 p-4 bg-white/50 rounded-lg border border-primary-200">
                    <div>
                      <Label htmlFor="distributorSecret">Distributor Secret Key</Label>
                      <Input
                        id="distributorSecret"
                        type="password"
                        value={form.distributorSecret}
                        onChange={(e) => updateForm('distributorSecret', e.target.value)}
                        placeholder="Enter distributor secret key (starts with S)"
                      />
                      <p className="text-xs text-primary-600 mt-1">
                        The public key will be derived from the secret key
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Execution Panel */}
            <Card className="card-primary">
              <CardHeader className="card-header-primary">
                <CardTitle className="text-xl">🚀 Execute Create Asset</CardTitle>
                <CardDescription className="text-primary-100">
                  Issue tokens from issuer to distributor
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Operation Details */}
                <div className="section-operation">
                  <h3 className="text-lg font-semibold text-accent flex items-center gap-2">
                    📋 Operation Details
                  </h3>
                  <div className="p-4 bg-white/50 rounded-lg border border-accent-200">
                    <div className="space-y-2 text-sm">
                      <p><strong>Operation:</strong> Payment (Asset Issuance)</p>
                      <p><strong>Asset Code:</strong> {form.assetCode || 'Not specified'}</p>
                      <p><strong>Amount:</strong> {form.initialAmount || 'Not specified'}</p>
                      <p className="text-xs text-gray-500 mt-2">
                        Issuer and distributor public keys will be derived from secret keys
                      </p>
                    </div>                  </div>
                </div>

                {/* Prerequisites */}
                <div className="section-prerequisites">
                  <h3 className="text-lg font-semibold text-warning flex items-center gap-2">
                    ⚠️ Prerequisites
                  </h3>
                  <div className="p-4 bg-warning-50 rounded-lg border border-warning-200">
                    <ul className="text-sm text-warning-700 space-y-1">
                      <li>• Distributor must have a trust line for this asset</li>
                      <li>• Issuer must have enough Test-π for fees</li>
                      <li>• Both accounts must exist and be funded</li>
                    </ul>
                  </div>
                </div>

                {/* Execute Button */}
                <div className="section-execute">
                  <Button
                    onClick={executeCreateAsset}
                    disabled={isLoading || !validateForm()}
                    className="w-full btn-primary"
                    size="lg"
                  >
                    {isLoading ? 'Issuing Tokens...' : 'Issue Tokens'}
                  </Button>
                </div>

                {/* Results */}
                {result && (
                  <div className="section-results">
                    <h3 className="text-lg font-semibold text-success flex items-center gap-2">
                      ✅ Results
                    </h3>
                    <div className="p-4 bg-success-50 rounded-lg border border-success-200">
                      <p className="text-success-700 font-medium">{result.message}</p>
                      {result.hash && (
                        <div className="mt-2">
                          <p className="text-sm text-success-600">
                            <strong>Transaction Hash:</strong>
                          </p>
                          <p className="text-xs font-mono bg-success-100 p-2 rounded mt-1 break-all">
                            {result.hash}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Error Display */}
                {error && (
                  <div className="section-error">
                    <h3 className="text-lg font-semibold text-error flex items-center gap-2">
                      ❌ Error
                    </h3>
                    <div className="p-4 bg-error-50 rounded-lg border border-error-200">
                      <p className="text-error-700 whitespace-pre-line">{error}</p>
                    </div>
                  </div>
                )}

                {/* Navigation */}
                <div className="text-center space-y-2">
                  <Link href="/change-trust">
                    <Button className="btn-outline w-full">← Step 1: Change Trust</Button>
                  </Link>
                  <Link href="/">
                    <Button className="btn-outline w-full">Back to Home</Button>
                  </Link>
                  <Link href="/tokenization">
                    <Button className="btn-outline w-full">→ Go to Full Tokenization</Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
