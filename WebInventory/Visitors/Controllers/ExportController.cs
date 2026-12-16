using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using WebInventory.Models;
using WebInventory.Services;
using WebInventory.Visitors.Models;
using WebInventory.Visitors.Services;

namespace WebInventory.Visitors.Controllers;

[ApiController]
[Route("api/visitor/export")]
public class ExportController(IFileWriterFactory fileWriterFactory, VisitorsService visitorsService) : ControllerBase
{
    [HttpPost("csv")]
    public async Task<IActionResult> ExportCsv(DateTime? from, DateTime? to)
    {
        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        List<Visitor> visitors = await visitorsService.GetVisitors(from, to, userId);
        IFileWriter writer = fileWriterFactory.GetWriter("csv");
        List<ColumnDefinition<Visitor>> columns = VisitorMap.Columns;
        byte[] fileBytes = await writer.Write(visitors, columns);
        string fileName = $"visitors-{DateTime.UtcNow:yyyyMMdd}.{writer.Format}";

        return File(fileBytes, writer.ContentType, fileName);
    }

    [HttpPost("excel")]
    public async Task<IActionResult> ExportExcel(DateTime? from, DateTime? to)
    {
        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        List<Visitor> visitors = await visitorsService.GetVisitors(from, to, userId);
        IFileWriter writer = fileWriterFactory.GetWriter("xlsx");
        List<ColumnDefinition<Visitor>> columns = VisitorMap.Columns;
        byte[] fileBytes = await writer.Write(visitors, columns);
        string fileName = $"visitors-{DateTime.UtcNow:yyyyMMdd}.{writer.Format}";

        return File(fileBytes, writer.ContentType, fileName);
    }
}