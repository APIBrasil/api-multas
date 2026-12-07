"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.relatorioPdf = void 0;
const armazenamentoRelatoriosPdf_1 = require("../utils/armazenamentoRelatoriosPdf");
class RelatorioPdf {
    constructor() {
        this.index = async (req, res) => {
            res.set('Cache-Control', 'private, no-store');
            res.set('X-Content-Type-Options', 'nosniff');
            try {
                const arquivo = await (0, armazenamentoRelatoriosPdf_1.lerRelatorioPdf)(req.params.id);
                if (!arquivo)
                    return res.status(404).json({ code: 'PDF_NOT_FOUND', message: 'Relatório não encontrado ou expirado.' });
                res.set('Content-Type', 'application/pdf');
                res.set('Content-Disposition', 'inline; filename="consulta-veicular.pdf"');
                return res.send(arquivo);
            }
            catch (_a) {
                return res.status(500).json({ code: 'PDF_DOWNLOAD_FAILED', message: 'Não foi possível abrir o relatório PDF. Tente novamente.' });
            }
        };
    }
}
exports.relatorioPdf = new RelatorioPdf();
