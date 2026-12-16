using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using WebInventory.Data;
using WebInventory.Visitors.Models;
using WebInventory.Visitors.Services;

namespace WebInventory.Visitors.Controllers;

[ApiController]
[Route("api/visitor")]
public class VisitorController(EfDbContext context, VisitorsService visitorsService) : ControllerBase
{
    [HttpPost("in")]
    public async Task<IActionResult> Upsert([FromBody] List<Visitor> visitors)
    {
        if (visitors.Count == 0)
        {
            return BadRequest("No visitors provided.");
        }

        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        HashSet<int> ids = [.. visitors.Where(v => v.Id != 0).Select(v => v.Id)];
        Dictionary<int, Visitor> existing = await context.Visitors
            .Where(v => v.UserId == userId && ids.Contains(v.Id))
            .ToDictionaryAsync(v => v.Id);

        List<Visitor> result = []; // same order as the request: the client matches ids by position
        foreach (Visitor incoming in visitors)
        {
            incoming.DateIn = VisitorsService.AsUtc(incoming.DateIn);
            incoming.DateOut = VisitorsService.AsUtc(incoming.DateOut);
            string note = incoming.TrimLength(incoming.Note);

            if (existing.TryGetValue(incoming.Id, out Visitor db))
            {
                // Known record that belongs to this user: update every field (last write wins).
                db.Badge = incoming.TrimLength(incoming.Badge);
                db.Name = incoming.TrimLength(incoming.Name);
                db.Role = incoming.TrimLength(incoming.Role);
                db.Destination = incoming.TrimLength(incoming.Destination);
                db.Note = note;
                db.DateIn = incoming.DateIn;
                db.DateOut = incoming.DateOut; // NoDate here means "back on site", so reopening works too
                result.Add(db);
            }
            else
            {
                // New record
                incoming.UserId = userId;
                incoming.Name = incoming.TrimLength(incoming.Name);
                incoming.Note = note;
                context.Visitors.Add(incoming);
                result.Add(incoming);
            }
        }

        await context.SaveChangesAsync();

        return Ok(result);
    }

    [HttpPost("get")]
    public async Task<IActionResult> Get(DateTime? from, DateTime? to)
    {
        int userId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        List<Visitor> visitors = await visitorsService.GetVisitors(from, to, userId);

        return Ok(visitors);
    }
}