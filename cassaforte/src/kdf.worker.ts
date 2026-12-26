import { argon2id } from 'hash-wasm';

self.onmessage = async (e: MessageEvent) => {
  const { secret, salt, params } = e.data;
  const hash = await argon2id({
    password: secret, salt, memorySize: params.m, iterations: params.t,
    parallelism: params.p, hashLength: 32, outputType: 'binary',
  });
  self.postMessage(hash);
};
