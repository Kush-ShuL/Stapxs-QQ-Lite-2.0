use std::cell::RefCell;
use windows::{
    Foundation::{IPropertyValue, PropertyValue},
    Graphics::Effects::{
        IGraphicsEffect, IGraphicsEffect_Impl, IGraphicsEffectSource, IGraphicsEffectSource_Impl,
    },
    System::{DispatcherQueue, DispatcherQueueController},
    UI::Composition::{
        CompositionEffectBrush, CompositionEffectSourceParameter, Compositor,
        Desktop::DesktopWindowTarget, SpriteVisual,
    },
    Win32::{
        Foundation::{E_INVALIDARG, HWND},
        Graphics::{
            Direct2D::CLSID_D2D1GaussianBlur,
            Dwm::{DWMWA_USE_HOSTBACKDROPBRUSH, DwmSetWindowAttribute},
        },
        System::WinRT::{
            Composition::ICompositorDesktopInterop,
            CreateDispatcherQueueController, DQTAT_COM_STA, DQTYPE_THREAD_CURRENT,
            DispatcherQueueOptions,
            Graphics::Direct2D::{
                GRAPHICS_EFFECT_PROPERTY_MAPPING, GRAPHICS_EFFECT_PROPERTY_MAPPING_DIRECT,
                IGraphicsEffectD2D1Interop, IGraphicsEffectD2D1Interop_Impl,
            },
        },
    },
};
use windows_core::{GUID, HSTRING, Interface, PCWSTR, Result, implement};

// Windows Composition consumes Direct2D effects through this WinRT interface.
#[implement(IGraphicsEffect, IGraphicsEffectSource, IGraphicsEffectD2D1Interop)]
struct GaussianBlur {
    source: IGraphicsEffectSource,
}
impl IGraphicsEffectSource_Impl for GaussianBlur_Impl {}
impl IGraphicsEffect_Impl for GaussianBlur_Impl {
    fn Name(&self) -> Result<HSTRING> {
        Ok("Blur".into())
    }
    fn SetName(&self, _: &HSTRING) -> Result<()> {
        Err(windows_core::Error::from(E_INVALIDARG))
    }
}
impl IGraphicsEffectD2D1Interop_Impl for GaussianBlur_Impl {
    fn GetEffectId(&self) -> Result<GUID> {
        Ok(CLSID_D2D1GaussianBlur)
    }
    fn GetNamedPropertyMapping(
        &self,
        name: &PCWSTR,
        index: *mut u32,
        mapping: *mut GRAPHICS_EFFECT_PROPERTY_MAPPING,
    ) -> Result<()> {
        unsafe {
            if name.to_string()? != "StandardDeviation" {
                return Err(E_INVALIDARG.into());
            }
            *index = 0;
            *mapping = GRAPHICS_EFFECT_PROPERTY_MAPPING_DIRECT;
        }
        Ok(())
    }
    fn GetPropertyCount(&self) -> Result<u32> {
        Ok(3)
    }
    fn GetProperty(&self, index: u32) -> Result<IPropertyValue> {
        match index {
            0 => PropertyValue::CreateSingle(12.0)?.cast(),
            1 | 2 => PropertyValue::CreateUInt32(1)?.cast(), // Balanced optimization, hard border.
            _ => Err(E_INVALIDARG.into()),
        }
    }
    fn GetSourceCount(&self) -> Result<u32> {
        Ok(1)
    }
    fn GetSource(&self, index: u32) -> Result<IGraphicsEffectSource> {
        if index == 0 {
            Ok(self.source.clone())
        } else {
            Err(E_INVALIDARG.into())
        }
    }
}

struct Backdrop {
    brush: CompositionEffectBrush,
    visual: SpriteVisual,
    _target: DesktopWindowTarget,
    _queue: Option<DispatcherQueueController>,
}
thread_local! { static BACKDROP: RefCell<Option<Backdrop>> = const { RefCell::new(None) }; }

pub fn install(hwnd: HWND, radius: f32) -> Result<()> {
    let queue = if DispatcherQueue::GetForCurrentThread().is_err() {
        Some(unsafe {
            CreateDispatcherQueueController(DispatcherQueueOptions {
                dwSize: size_of::<DispatcherQueueOptions>() as u32,
                threadType: DQTYPE_THREAD_CURRENT,
                apartmentType: DQTAT_COM_STA,
            })?
        })
    } else {
        None
    };
    let compositor = Compositor::new()?;
    let enabled = 1i32;
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_HOSTBACKDROPBRUSH,
            (&enabled as *const i32).cast(),
            4,
        )?
    };
    let interop: ICompositorDesktopInterop = compositor.cast()?;
    let target = unsafe { interop.CreateDesktopWindowTarget(hwnd, false)? };
    let source_name = HSTRING::from("Desktop");
    let effect: IGraphicsEffect = GaussianBlur {
        source: CompositionEffectSourceParameter::Create(&source_name)?.cast()?,
    }
    .into();
    let property = HSTRING::from("Blur.StandardDeviation");
    let properties = windows_collections::IIterable::<HSTRING>::from(vec![property.clone()]);
    let brush = compositor
        .CreateEffectFactoryWithProperties(&effect, &properties)?
        .CreateBrush()?;
    brush.SetSourceParameter(&source_name, &compositor.CreateHostBackdropBrush()?)?;
    let visual = compositor.CreateSpriteVisual()?;
    let mut size = visual.RelativeSizeAdjustment()?;
    size.X = 1.0;
    size.Y = 1.0;
    visual.SetRelativeSizeAdjustment(size)?;
    visual.SetBrush(&brush)?;
    target.SetRoot(&visual)?;
    BACKDROP.set(Some(Backdrop {
        brush,
        visual,
        _target: target,
        _queue: queue,
    }));
    set_radius(radius)
}

pub fn set_radius(radius: f32) -> Result<()> {
    BACKDROP.with_borrow(|backdrop| {
        let backdrop = backdrop
            .as_ref()
            .ok_or_else(|| windows_core::Error::from(windows::Win32::Foundation::E_NOTIMPL))?;
        let radius = radius.clamp(0.0, 32.0);
        backdrop
            .brush
            .Properties()?
            .InsertScalar(&"Blur.StandardDeviation".into(), radius)?;
        // The host backdrop already includes a system blur. Blend it in from clear glass.
        backdrop.visual.SetOpacity((radius / 12.0).min(1.0))
    })
}
