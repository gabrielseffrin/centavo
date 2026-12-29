import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Imita o Android dentro do Expo Go, que é o caso mais restrito: cada app só alcança a própria
 * pasta, e o nome dela já vem com "%" (`%40anonymous%2Fcentavo`).
 */
const aparelho = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'centavo aparelho-')));
const DO_APP = 'ExperienceData/%40anonymous%2Fcentavo-0000';
const documentos = path.join(aparelho, 'files', DO_APP);
const cache = path.join(aparelho, 'cache', DO_APP);
for (const pasta of [documentos, cache]) fs.mkdirSync(pasta, { recursive: true });
/** Onde o SQLite gravaria sozinho: fora da pasta do app. */
export const pastaPadraoDoSQLite = path.join(aparelho, 'files', 'SQLite');

type Base = string | { uri: string };

class Caminho {
  protected caminho: string;
  constructor(base: Base, ...resto: string[]) {
    const uri = typeof base === 'string' ? base : base.uri;
    if (!uri.startsWith('file:///')) throw new Error(`Esperava uma URI file:///, veio ${uri}`);
    this.caminho = path.join(fileURLToPath(uri), ...resto);
  }
  get uri() { return pathToFileURL(this.caminho).href; }
  get name() { return path.basename(this.caminho); }
  protected get permitido() {
    return [documentos, cache].some((pasta) => this.caminho === pasta || this.caminho.startsWith(`${pasta}/`));
  }
  protected exigirPermissao() {
    if (!this.permitido) throw new Error("Missing 'READ' permission for accessing the file.");
  }
  /** Sem permissão, o Android responde que não existe, em vez de falhar. */
  get exists() { return this.permitido && fs.existsSync(this.caminho); }
}

export class Directory extends Caminho {
  delete() { this.exigirPermissao(); fs.rmSync(this.caminho, { recursive: true }); }
  create({ intermediates = false, idempotent = false } = {}) {
    this.exigirPermissao();
    if (this.exists && idempotent) return;
    fs.mkdirSync(this.caminho, { recursive: intermediates });
  }
  list() {
    this.exigirPermissao();
    return fs.readdirSync(this.caminho).map((nome) => new File(this, nome));
  }
}

export class File extends Caminho {
  delete() { this.exigirPermissao(); fs.unlinkSync(this.caminho); }
  create() { this.exigirPermissao(); fs.writeFileSync(this.caminho, '', { flag: 'wx' }); }
  async write(conteudo: string | Uint8Array) { this.exigirPermissao(); fs.writeFileSync(this.caminho, conteudo); }
  async bytes() { this.exigirPermissao(); return new Uint8Array(fs.readFileSync(this.caminho)); }
  copySync(destino: File) {
    this.exigirPermissao();
    destino.exigirPermissao();
    fs.copyFileSync(this.caminho, destino.caminho);
  }
  rename(novo: string) {
    this.exigirPermissao();
    const destino = path.join(path.dirname(this.caminho), novo);
    fs.renameSync(this.caminho, destino);
    this.caminho = destino;
  }
}

export const Paths = {
  get document() { return new Directory(pathToFileURL(documentos).href); },
  get cache() { return new Directory(pathToFileURL(cache).href); },
};
