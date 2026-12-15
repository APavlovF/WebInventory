using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WebInventory.Data;
using WebInventory.Visitors.Models;

namespace WebInventory.Visitors.Controllers;

[ApiController]
[Route("api/visitor")]
public class VisitorController(EfDbContext context) : ControllerBase
{
    [HttpPost("in")]
    public async Task<IActionResult> Add([FromBody] List<Visitor> visitors)
    {
        if (visitors.Count == 0)
        {
            return BadRequest("No visitors provided.");
        }

        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        foreach (Visitor visitor in visitors)
        {
            visitor.UserId = userId;
        }

        await context.Visitors.AddRangeAsync(visitors);
        await context.SaveChangesAsync();

        return Ok($"Saved {visitors.Count} entries.");
    }

    [HttpPost("get")]
    public async Task<IActionResult> Get(DateTime? from, DateTime? to)
    {
        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        DateTime start = from ?? DateTime.MinValue;
        DateTime end = to ?? DateTime.MaxValue;

        List<Visitor> visitors = await context.Visitors.Where(v => v.UserId == userId)
            .Where(v => v.DateIn >= start && v.DateOut <= end).ToListAsync();

        return Ok(visitors);
    }
}