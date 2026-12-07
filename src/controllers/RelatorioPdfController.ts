import { Request, Response } from 'express';
import { lerRelatorioPdf } from '../utils/armazenamentoRelatoriosPdf';

class RelatorioPdf {
    index = async (req: Request, res: Response) => {
        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');
        try {
            const arquivo = await lerRelatorioPdf(req.params.id);
            if (!arquivo) return res.status(404).json({ code: 'PDF_NOT_FOUND', message: 'Relatório não encontrado ou expirado.' });
            res.set('Content-Type', 'application/pdf');
            res.set('Content-Disposition', 'inline; filename="consulta-veicular.pdf"');
            return res.send(arquivo);
        } catch {
            return res.status(500).json({ code: 'PDF_DOWNLOAD_FAILED', message: 'Não foi possível abrir o relatório PDF. Tente novamente.' });
        }
    };
}

export const relatorioPdf = new RelatorioPdf();
