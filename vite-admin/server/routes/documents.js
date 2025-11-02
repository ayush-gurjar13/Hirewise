import express from 'express';
import documentService from '../services/documentService.js';

const router = express.Router();

// Generate application report
router.post('/generate/:applicationId', async (req, res) => {
  try {
    const { applicationId } = req.params;
    const { format = 'pdf' } = req.body;

    if (!['pdf', 'docx'].includes(format.toLowerCase())) {
      return res.status(400).json({ 
        error: 'Invalid format. Use "pdf" or "docx"' 
      });
    }

    const report = await documentService.generateApplicationReport(
      parseInt(applicationId), 
      format
    );

    res.json({
      success: true,
      message: 'Report generated successfully',
      report: {
        fileName: report.fileName,
        url: report.url,
        format: report.format,
        applicationId: parseInt(applicationId)
      }
    });

  } catch (error) {
    console.error('Error generating report:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to generate report' 
    });
  }
});

// Get all reports for an application
router.get('/reports/:applicationId', async (req, res) => {
  try {
    const { applicationId } = req.params;
    
    const reports = await documentService.getApplicationReports(
      parseInt(applicationId)
    );

    res.json({
      success: true,
      reports: reports.map(report => ({
        name: report.name,
        size: report.metadata?.size,
        lastModified: report.updated_at,
        url: `${process.env.SUPABASE_URL}/storage/v1/object/public/application-reports/${report.name}`
      }))
    });

  } catch (error) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to fetch reports' 
    });
  }
});

// Delete a report
router.delete('/reports/:fileName', async (req, res) => {
  try {
    const { fileName } = req.params;
    
    await documentService.deleteReport(fileName);

    res.json({
      success: true,
      message: 'Report deleted successfully'
    });

  } catch (error) {
    console.error('Error deleting report:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to delete report' 
    });
  }
});

// Download report content (for HTML/PDF conversion)
router.get('/content/:applicationId', async (req, res) => {
  try {
    const { applicationId } = req.params;
    const { format = 'html' } = req.query;

    const report = await documentService.generateApplicationReport(
      parseInt(applicationId), 
      format
    );

    if (format === 'html') {
      res.setHeader('Content-Type', 'text/html');
      res.send(report.content);
    } else {
      res.setHeader('Content-Type', 'text/plain');
      res.send(report.content);
    }

  } catch (error) {
    console.error('Error getting report content:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to get report content' 
    });
  }
});

export default router;
